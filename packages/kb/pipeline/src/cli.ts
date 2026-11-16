import { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { KB_MODEL_PROVIDERS } from '@deepseek-ai/dsh-kb-interpret'
import { reindexDate, searchKnowledge, formatSearchHits } from '@deepseek-ai/dsh-kb-retrieval'
import { classifyByRules, classifyByModel, saveRelevanceTag, tagFromVerdict, listRelevanceTags, getRelevanceTag } from '@deepseek-ai/dsh-kb-tagging'
import { ingestUrl, queryToday, searchToday, formatTodayAnswer } from './index.ts'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * CLI driver for the M2/M3 local pipeline. Not a product entrypoint — the
 * temporary local interface until M1/M4 own the real ones.
 *
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts ingest <url> [--data-root DIR] [--provider deepseek]
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts today [--date YYYY-MM-DD] [--data-root DIR] [--search 关键词]
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts search <query> [--date YYYY-MM-DD] [--data-root DIR]
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts tag [--date YYYY-MM-DD] [--data-root DIR]   backfill relevance tags
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts tags [--data-root DIR]                      print the tag ledger
 *   node --import tsx/esm packages/kb/pipeline/src/cli.ts reindex [--date YYYY-MM-DD] [--data-root DIR]
 */

interface CliArgs {
  readonly command: string
  readonly positional: readonly string[]
  readonly dataRoot: string
  readonly date: string
  readonly search: string | undefined
  readonly provider: string
}

function parseArgs(argv: readonly string[]): CliArgs {
  const [command = 'help', ...rest] = argv
  const positional: string[] = []
  let dataRoot = process.env.KB_DATA_ROOT ?? join(process.cwd(), '.kb-data')
  let date = new Date().toISOString().slice(0, 10)
  let search: string | undefined
  let provider = process.env.KB_MODEL_PROVIDER ?? 'deepseek'
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? ''
    if (arg === '--data-root') { dataRoot = rest[++i] ?? dataRoot }
    else if (arg === '--date') { date = rest[++i] ?? date }
    else if (arg === '--search') { search = rest[++i] }
    else if (arg === '--provider') { provider = rest[++i] ?? provider }
    else positional.push(arg)
  }
  return { command, positional, dataRoot, date, search, provider }
}

/** Read the cookies path from ~/.dsh/video.json (the B0-deployed plugin config). */
function resolveCookiesPath(): string | null {
  const videoConfigPath = join(homedir(), '.dsh', 'video.json')
  if (!existsSync(videoConfigPath)) return null
  try {
    const config = JSON.parse(readFileSync(videoConfigPath, 'utf8')) as { cookies?: string }
    return config.cookies ?? null
  } catch {
    return null
  }
}

/** Read the ASR endpoint from ~/.dsh/asr.json (the B0-deployed service config). */
function resolveAsrConfig(): { baseUrl: string; model: string; language: string } {
  const asrConfigPath = join(homedir(), '.dsh', 'asr.json')
  if (!existsSync(asrConfigPath)) {
    throw new Error('缺少 ~/.dsh/asr.json（B0 部署的本地转写服务配置）；音频兜底路径需要它')
  }
  const config = JSON.parse(readFileSync(asrConfigPath, 'utf8')) as { baseUrl?: string; model?: string; language?: string }
  if (config.baseUrl === undefined || config.model === undefined) {
    throw new Error('~/.dsh/asr.json 缺少 baseUrl/model 字段')
  }
  return { baseUrl: config.baseUrl, model: config.model, language: config.language ?? 'zh' }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2))
  if (args.command === 'ingest') {
    const url = args.positional[0]
    if (url === undefined) {
      console.error('用法: ingest <url> [--data-root 目录]')
      return 2
    }
    const store = new KbStore(args.dataRoot)
    const modelConfig = KB_MODEL_PROVIDERS[args.provider]
    if (modelConfig === undefined) {
      console.error(`未知 provider: ${args.provider}（可选：${Object.keys(KB_MODEL_PROVIDERS).join(', ')}）`)
      return 2
    }
    const cookiesPath = resolveCookiesPath()
    if (cookiesPath === null || !existsSync(cookiesPath)) {
      console.error('缺少 B 站 cookies：~/.dsh/video.json 的 cookies 字段指向的文件不存在')
      return 2
    }
    const asr = resolveAsrConfig()
    const result = await ingestUrl({
      url,
      store,
      origin: 'cli',
      config: {
        video: { cookiesPath, maxDurationSeconds: 3600, coverageFullThreshold: 0.7 },
        web: { maxBytes: 5 * 1024 * 1024, timeoutMs: 30_000 },
        asr,
        model: modelConfig,
      },
    })
    console.log(JSON.stringify(result, null, 2))
    return result.outcome === 'failed' ? 1 : 0
  }
  if (args.command === 'today') {
    const store = new KbStore(args.dataRoot)
    if (args.search !== undefined) {
      const hits = searchToday(store, args.date, args.search)
      console.log(`检索 "${args.search}" 命中 ${hits.length} 条：`)
      for (const hit of hits) console.log(`- ${hit.recordId}: ${hit.interpretation.split('\n')[0]}`)
      return 0
    }
    console.log(formatTodayAnswer(queryToday(store, args.date)))
    return 0
  }
  if (args.command === 'search') {
    const query = args.positional.join(' ')
    if (query.trim() === '') {
      console.error('用法: search <query> [--date YYYY-MM-DD]')
      return 2
    }
    const store = new KbStore(args.dataRoot)
    const result = searchKnowledge(store.database, query, { date: args.date })
    console.log(formatSearchHits(result))
    return 0
  }
  if (args.command === 'reindex') {
    const store = new KbStore(args.dataRoot)
    const count = reindexDate(store, args.date)
    console.log(`已重建 ${args.date} 的全文索引行：${count} 条`)
    return 0
  }
  if (args.command === 'tag') {
    const store = new KbStore(args.dataRoot)
    let tagged = 0
    let skipped = 0
    let failed = 0
    for (const record of store.listDailyRecordsByDate(args.date)) {
      if (getRelevanceTag(store.database, record.sourceId) !== null) {
        skipped += 1
        continue
      }
      const source = store.getSource(record.sourceId)
      if (source === null) {
        skipped += 1
        continue
      }
      const input = { title: source.title, topics: record.topics, interpretationHead: record.interpretation.slice(0, 800) }
      const ruled = classifyByRules(input)
      if (ruled !== null) {
        saveRelevanceTag(store.database, tagFromVerdict(record.sourceId, record.recordId, ruled, 'rule'))
        tagged += 1
        continue
      }
      const modelConfig = KB_MODEL_PROVIDERS[args.provider]
      if (modelConfig === undefined) {
        console.error(`未知 provider: ${args.provider}（可选：${Object.keys(KB_MODEL_PROVIDERS).join(', ')}）`)
        failed += 1
        continue
      }
      const key = process.env[modelConfig.apiKeyEnv]
      if (key === undefined || key === '') {
        console.error(`kb tag: 规则不自信且 ${modelConfig.apiKeyEnv} 未设置，${record.sourceId} 留空不标签`)
        failed += 1
        continue
      }
      try {
        const decided = await classifyByModel(input, { baseUrl: modelConfig.baseUrl, key, model: modelConfig.model })
        saveRelevanceTag(store.database, tagFromVerdict(record.sourceId, record.recordId, decided, 'model'))
        tagged += 1
      } catch (error) {
        console.error(`kb tag: ${record.sourceId} 模型标签失败：${error instanceof Error ? error.message : String(error)}`)
        failed += 1
      }
    }
    console.log(`标签回填完成：新标 ${tagged}，已有跳过 ${skipped}，失败留空 ${failed}`)
    return failed > 0 ? 1 : 0
  }
  if (args.command === 'tags') {
    const store = new KbStore(args.dataRoot)
    const ledger = listRelevanceTags(store.database)
    console.log(`相关性标签台账（${ledger.length} 条）：`)
    for (const tag of ledger) {
      const source = store.getSource(tag.sourceId)
      console.log(`- [${tag.relevance === 'high' ? '高' : '低'}｜${tag.basis}] ${source?.title ?? tag.sourceId}`)
      console.log(`  理由：${tag.reason}（记录 ${tag.recordId ?? '无'}，时间 ${tag.taggedAt}）`)
    }
    return 0
  }
  console.log('用法: cli.ts <ingest|today|search|tag|tags|reindex> ...')
  return 2
}

main().then(code => process.exit(code)).catch((error: unknown) => {
  console.error(String(error))
  process.exit(1)
})
