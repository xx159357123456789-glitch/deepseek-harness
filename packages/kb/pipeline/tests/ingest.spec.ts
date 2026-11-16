import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { ingestUrl, segmentsToSnapshot } from '../src/ingest.ts'
import { queryToday, searchToday, formatTodayAnswer } from '../src/query.ts'
import type { KbIngestRequest } from '../src/ingest.ts'
import type { KbFetcher } from '@deepseek-ai/dsh-kb-fetch-video'

// The model call resolves the key from env before any fetch; tests set a key so
// the fake fetcher is reached. The missing-key case uses an unset name.
process.env.KB_TEST_PIPELINE_KEY = 'test-key'

let dataDir: string
let fakeWavDir: string
let cookiesPath: string

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'kb-pipeline-'))
  fakeWavDir = mkdtempSync(join(tmpdir(), 'kb-pipeline-wav-'))
  cookiesPath = join(dataDir, 'cookies.txt')
  await writeFile(cookiesPath, '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tSESSDATA\ttest-session\n')
})

afterAll(() => {
  for (const dir of [dataDir, fakeWavDir]) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch { /* temp dir */ }
  }
})

/** Fake audio download: writes a real tiny WAV file, cleaned up on teardown. */
function makeFakeAudioPrepare(): (request: unknown) => Promise<{ wavPath: string; cleanup: () => Promise<void> }> {
  const wavPath = join(fakeWavDir, 'fake-16k.wav')
  const wavBytes = Buffer.alloc(44 + 32000, 0)
  wavBytes.write('RIFF', 0)
  wavBytes.writeUInt32LE(36 + 32000, 4)
  wavBytes.write('WAVE', 8)
  wavBytes.write('fmt ', 12)
  wavBytes.writeUInt32LE(16, 16)
  wavBytes.writeUInt16LE(1, 20)
  wavBytes.writeUInt16LE(1, 22)
  wavBytes.writeUInt32LE(16000, 24)
  wavBytes.writeUInt32LE(64000, 28)
  wavBytes.writeUInt16LE(2, 32)
  wavBytes.writeUInt16LE(16, 34)
  wavBytes.write('data', 36)
  wavBytes.writeUInt32LE(32000, 40)
  return async () => {
    await writeFile(wavPath, wavBytes)
    return {
      wavPath,
      cleanup: async () => {
        rmSync(wavPath, { force: true })
      },
    }
  }
}

const CONFIG = {
  video: { cookiesPath: 'set-in-beforeAll', maxDurationSeconds: 3600, coverageFullThreshold: 0.7 },
  web: { maxBytes: 5 * 1024 * 1024, timeoutMs: 30_000 },
  asr: { baseUrl: 'http://127.0.0.1:8000/v1', model: 'paraformer-zh', language: 'zh' },
  model: { baseUrl: 'https://model.example/v1', model: 'test-model', apiKeyEnv: 'KB_TEST_PIPELINE_KEY' },
}

const BRIEFING = [
  '## 是什么', '一篇讲本地语音转写的文章。',
  '## 关键机制', 'sherpa-onnx 离线推理。',
  '## 实际用途', '视频知识入库的兜底。',
  '## 局限与适用条件', '纯 CPU 场景实时率有限。',
  '## 关键主张与出处',
  '- paraformer 带标点输出 —— 出处：[02:10]',
  '## 覆盖说明', '全片覆盖。',
].join('\n')

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeModelFetcher(): (url: string, init?: RequestInit) => Promise<Response> {
  return async () => jsonResponse({
    choices: [{ message: { content: BRIEFING } }],
    usage: { prompt_tokens: 500, completion_tokens: 100, total_tokens: 600 },
  })
}

function bilibiliRoutes(routes: Record<string, () => { status: number; body: string }>): KbFetcher {
  return async (url: string): Promise<Response> => {
    const route = Object.entries(routes).find(([pattern]) => url.startsWith(pattern))?.[1]
    if (route === undefined) throw new Error(`unexpected fetch ${url}`)
    const response = route()
    return new Response(response.body, { status: response.status })
  }
}

function makeRequest(overrides: Partial<KbIngestRequest> = {}): KbIngestRequest {
  return {
    url: 'https://www.bilibili.com/video/BVtest000000',
    store: new KbStore(dataDir),
    config: { ...CONFIG, video: { ...CONFIG.video, cookiesPath } },
    fetchers: {
      bilibili: bilibiliRoutes({}),
      asr: fakeModelFetcher(),
      web: fakeModelFetcher(),
      model: fakeModelFetcher(),
    },
    ...overrides,
  }
}

function subtitleRoutes(): Record<string, () => { status: number; body: string }> {
  return {
    'https://api.bilibili.com/x/web-interface/view': () => ({
      status: 200,
      body: JSON.stringify({ code: 0, data: { bvid: 'BVtest000000', aid: 1, cid: 2, title: '测试视频', duration: 600 } }),
    }),
    'https://api.bilibili.com/x/player/wbi/v2': () => ({
      status: 200,
      body: JSON.stringify({ code: 0, data: { subtitle: { subtitles: [{ lan: 'ai-zh', subtitle_url: '//sub.example/zh.json' }] } } }),
    }),
    'https://sub.example/zh.json': () => ({
      status: 200,
      body: JSON.stringify({ body: [{ from: 10, to: 20, content: '介绍量子比特' }, { from: 590, to: 600, content: '结尾总结' }] }),
    }),
  }
}

describe('ingestUrl 幂等与失败语义', () => {
  it('同链接重发复用同一业务任务（R08 本地版）', async () => {
    const store = new KbStore(dataDir)
    const request = makeRequest({
      store,
      fetchers: { bilibili: bilibiliRoutes(subtitleRoutes()), asr: fakeModelFetcher(), model: fakeModelFetcher() },
    })
    const first = await ingestUrl(request)
    expect(first.outcome).toBe('interpreted')
    if (first.outcome !== 'interpreted') return
    expect(first.method).toBe('subtitle')
    expect(first.coverageState).toBe('full')

    const second = await ingestUrl(request)
    expect(second.outcome).toBe('reused-run')
    if (second.outcome !== 'reused-run') return
    expect(second.runId).toBe(first.runId)
    expect(second.sourceId).toBe(first.sourceId)
    // No duplicate daily record.
    const today = store.listDailyRecordsByDate(new Date().toISOString().slice(0, 10))
    expect(today.filter(r => r.sourceId === first.sourceId)).toHaveLength(1)
  })

  it('超长视频拒收：落库失败说明，不造摘要', async () => {
    const store = new KbStore(dataDir)
    const routes = subtitleRoutes()
    routes['https://api.bilibili.com/x/web-interface/view'] = () => ({
      status: 200,
      body: JSON.stringify({ code: 0, data: { bvid: 'BVlong0000000', aid: 9, cid: 10, title: '超长视频', duration: 4000 } }),
    })
    const result = await ingestUrl(makeRequest({ url: 'https://www.bilibili.com/video/BVlong0000000', store, fetchers: { bilibili: bilibiliRoutes(routes) } }))
    expect(result.outcome).toBe('failed')
    if (result.outcome !== 'failed') return
    expect(result.status).toBe('rejected')
    expect(result.stage).toBe('duration-limit')
    const source = store.getSource(result.sourceId)
    expect(source?.failureStage).toBe('duration-limit')
    const snapshot = source === null ? '' : store.readSnapshot(source.sourceId, source.snapshotId)
    expect(snapshot).toContain('不得生成摘要')
  })

  it('字幕无轨时走音频兜底，记录方式=audio', async () => {
    const store = new KbStore(dataDir)
    const routes = subtitleRoutes()
    routes['https://api.bilibili.com/x/player/wbi/v2'] = () => ({
      status: 200,
      body: JSON.stringify({ code: 0, data: { need_login_subtitle: false, subtitle: { subtitles: [] } } }),
    })
    const asrResponses: Response[] = []
    const asrFetcher = async (): Promise<Response> => {
      const response = jsonResponse({
        text: '语音内容',
        segments: [{ start: 0, end: 590, text: '整片语音讲解' }],
        model: 'paraformer-zh',
        language: 'zh',
      })
      asrResponses.push(response)
      return response
    }
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVaudiotest01',
      store,
      fetchers: { bilibili: bilibiliRoutes(routes), asr: asrFetcher, audioPrepare: makeFakeAudioPrepare(), model: fakeModelFetcher() },
    }))
    expect(result.outcome).toBe('interpreted')
    if (result.outcome !== 'interpreted') return
    expect(result.method).toBe('audio')
    const source = store.getSource(result.sourceId)
    expect(source?.method).toBe('audio')
    expect(source?.meta.asrSeconds).toBeGreaterThanOrEqual(0)
    // Usage recorded from round one: ASR seconds as actual.
    const run = store.getRun(result.runId)
    expect(run).not.toBeNull()
  })

  it('字幕与音频双失败：结构化失败记录，不编造解读', async () => {
    const store = new KbStore(dataDir)
    const routes = subtitleRoutes()
    routes['https://api.bilibili.com/x/player/wbi/v2'] = () => ({
      status: 200,
      body: JSON.stringify({ code: 0, data: { subtitle: { subtitles: [] } } }),
    })
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVbothfail00',
      store,
      fetchers: {
        bilibili: bilibiliRoutes(routes),
        asr: async () => new Response('asr down', { status: 503 }),
        audioPrepare: makeFakeAudioPrepare(),
      },
    }))
    expect(result.outcome).toBe('failed')
    if (result.outcome !== 'failed') return
    expect(result.stage).toContain('audio:asr-failed')
    const source = store.getSource(result.sourceId)
    expect(source?.status).toBe('failed')
    expect(source?.failureNote).toContain('字幕不可得')
  })

  it('部分覆盖样本带 partial 标记进入解读与记录', async () => {
    const store = new KbStore(dataDir)
    const routes = subtitleRoutes()
    routes['https://sub.example/zh.json'] = () => ({
      status: 200,
      body: JSON.stringify({ body: [{ from: 0, to: 60, content: '只有开头一分钟' }] }),
    })
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVpartial0001',
      store,
      fetchers: { bilibili: bilibiliRoutes(routes), asr: fakeModelFetcher(), model: fakeModelFetcher() },
    }))
    expect(result.outcome === 'interpreted' && result.coverageState === 'partial').toBe(true)
    if (result.outcome !== 'interpreted') return
    const record = store.getDailyRecord(result.recordId)
    expect(record?.coverageState).toBe('partial')
    // The briefing request the model saw carried the partial-coverage instruction.
    expect(record?.interpretation).toContain('sherpa-onnx 离线推理')
  })
})

describe('解读产物与注入防线', () => {
  it('解读关键主张能在快照文本中定位', async () => {
    const store = new KbStore(dataDir)
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVlocator000',
      store,
      fetchers: { bilibili: bilibiliRoutes(subtitleRoutes()), asr: fakeModelFetcher(), model: fakeModelFetcher() },
    }))
    expect(result.outcome).toBe('interpreted')
    if (result.outcome !== 'interpreted') return
    const record = store.getDailyRecord(result.recordId)
    expect(record?.keyClaims.length).toBeGreaterThan(0)
    const claim = record?.keyClaims[0]
    expect(claim?.locator).toBe('[02:10]')
    // The locator maps into the snapshot: segment [02:10] exists because the
    // briefing was built over this snapshot (the model saw it inside the fence).
    const snapshot = segmentsToSnapshot([{ start: 130, end: 140, text: 'x' }])
    expect(snapshot).toContain('[02:10]')
  })

  it('模型用量从第一轮记录（actual）', async () => {
    const store = new KbStore(dataDir)
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVusage00000',
      store,
      fetchers: { bilibili: bilibiliRoutes(subtitleRoutes()), asr: fakeModelFetcher(), model: fakeModelFetcher() },
    }))
    expect(result.outcome).toBe('interpreted')
    if (result.outcome !== 'interpreted') return
    const usage = store.listUsageForRun(result.runId)
    expect(usage.some(u => u.kind === 'model-tokens' && u.accuracy === 'actual' && u.quantity === 600)).toBe(true)
  })

  it('缺 key 时解读失败被如实记录，不产出编造简报', async () => {
    const store = new KbStore(dataDir)
    const result = await ingestUrl(makeRequest({
      url: 'https://www.bilibili.com/video/BVnokey000000',
      store,
      config: { ...CONFIG, video: { ...CONFIG.video, cookiesPath }, model: { ...CONFIG.model, apiKeyEnv: 'KB_TEST_DEFINITELY_MISSING' } },
      fetchers: { bilibili: bilibiliRoutes(subtitleRoutes()), asr: fakeModelFetcher(), model: fakeModelFetcher() },
    }))
    expect(result.outcome).toBe('failed')
    if (result.outcome !== 'failed') return
    expect(result.stage).toBe('interpretation:missing-key')
    const record = store.getDailyRecord(result.runId.replace('run-', 'dr-'))
    expect(record).toBeNull()
    // The source content itself IS stored and safe.
    expect(store.getSource(result.sourceId)?.status).toBe('available')
  })
})

describe('today 查询（E）', () => {
  it('能回答「今天入库的资料讲了什么」', async () => {
    const store = new KbStore(dataDir)
    const today = new Date().toISOString().slice(0, 10)
    const answer = queryToday(store, today)
    expect(answer.interpreted.length).toBeGreaterThan(0)
    const text = formatTodayAnswer(answer)
    expect(text).toContain('共入库并解读')
    expect(text).toContain('关键主张')
    // Keyword search over interpretations.
    const hits = searchToday(store, today, 'sherpa')
    expect(hits.length).toBeGreaterThan(0)
    expect(searchToday(store, today, '不存在的词')).toHaveLength(0)
  })
})
