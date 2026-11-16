import { detectPlatform, normalizeUrl } from '@deepseek-ai/dsh-kb-source-store'
import type { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { fetchSubtitles, fetchDanmaku, acquireAudioTranscript, type KbVideoFetchConfig, type KbFetcher, type KbTimedSegment, type KbAudioRequest } from '@deepseek-ai/dsh-kb-fetch-video'
import { fetchWebPage, type KbWebFetchConfig } from '@deepseek-ai/dsh-kb-fetch-web'
import { interpretSnapshot, type KbModelConfig } from '@deepseek-ai/dsh-kb-interpret'
import { classifyByRules, classifyByModel, saveRelevanceTag, tagFromVerdict } from '@deepseek-ai/dsh-kb-tagging'

/**
 * The ingest pipeline: URL in → acquisition → immutable snapshot → briefing
 * interpretation → SourceRecord + DailyRecord + Run/Usage out. Subtitle first,
 * audio fallback for subtitle-less videos, failures persisted with the exact
 * stage. Interpretation only runs on successfully acquired content.
 */

export interface KbPipelineFetchers {
  /** Fetcher for Bilibili APIs and subtitle downloads. */
  readonly bilibili?: KbFetcher
  /** Fetcher for the web page fetcher. */
  readonly web?: Parameters<typeof fetchWebPage>[2]
  /** Fetcher for the ASR endpoint. */
  readonly asr?: KbFetcher
  /** Fetcher for the interpretation model endpoint. */
  readonly model?: (url: string, init?: RequestInit) => Promise<Response>
  /** Injectable audio download+convert step (tests replace the process boundary). */
  readonly audioPrepare?: (request: KbAudioRequest) => Promise<{ wavPath: string; cleanup: () => Promise<void> }>
}

export interface KbPipelineConfig {
  readonly video: KbVideoFetchConfig
  readonly web: KbWebFetchConfig
  readonly asr: { baseUrl: string; model: string; language: string; key?: string }
  readonly model: KbModelConfig
}

export interface KbIngestRequest {
  readonly url: string
  readonly store: KbStore
  readonly config: KbPipelineConfig
  readonly origin?: string
  readonly fetchers?: KbPipelineFetchers
  /** Skip the model call (interpretation left empty) — for acquisition-only runs. */
  readonly skipInterpretation?: boolean
}

export type KbIngestResult =
  | {
    readonly outcome: 'interpreted'
    readonly runId: string
    readonly reusedRun: boolean
    readonly sourceId: string
    readonly recordId: string
    readonly method: 'web' | 'subtitle' | 'audio'
    readonly coverageState: 'full' | 'partial' | 'unknown'
    readonly coverage: number
  }
  | {
    readonly outcome: 'reused-run'
    readonly runId: string
    readonly sourceId: string | null
  }
  | {
    readonly outcome: 'failed'
    readonly runId: string
    readonly sourceId: string
    readonly stage: string
    readonly note: string
    readonly status: 'failed' | 'rejected'
  }

/** Serialize acquired segments into the snapshot text (timestamps included for locating). */
export function segmentsToSnapshot(segments: readonly KbTimedSegment[]): string {
  return segments.map((s) => {
    const stamp = `${String(Math.floor(s.start / 60)).padStart(2, '0')}:${String(Math.floor(s.start % 60)).padStart(2, '0')}`
    return `[${stamp}] ${s.text}`
  }).join('\n')
}

export async function ingestUrl(request: KbIngestRequest): Promise<KbIngestResult> {
  const { store } = request
  const urlNormalized = normalizeUrl(request.url)
  const runStart = store.startRun({ idempotencyKey: `ingest:${urlNormalized}`, scope: 'ingest' })
  if (runStart.reused) {
    const artifacts = runStart.run.artifacts
    return { outcome: 'reused-run', runId: runStart.run.runId, sourceId: artifacts.find(a => a.startsWith('src-')) ?? null }
  }
  const runId = runStart.run.runId
  const platform = detectPlatform(request.url)

  try {
    if (platform === 'bilibili') return await ingestBilibili(request, runId)
    return await ingestWeb(request, runId)
  } catch (error) {
    const note = error instanceof Error ? error.message : String(error)
    store.finishRun(runId, 'failed', [], note)
    throw error
  }
}

async function ingestBilibili(request: KbIngestRequest, runId: string): Promise<KbIngestResult> {
  const { store, config, fetchers } = request
  const bilibiliFetcher = fetchers?.bilibili ?? fetch
  const subtitles = await fetchSubtitles(request.url, config.video, bilibiliFetcher)

  if (subtitles.ok) {
    const snapshotText = segmentsToSnapshot(subtitles.segments)
    // B3: danmaku as assist corpus — stored beside the source metadata, never
    // treated as transcript content.
    const danmaku = await fetchDanmaku(subtitles.cid, bilibiliFetcher)
    const up = store.upsertSource({
      urlOriginal: request.url,
      title: subtitles.title,
      snapshotText,
      method: 'subtitle',
      coverage: subtitles.coverage,
      coverageState: subtitles.coverageState,
      durationSeconds: subtitles.durationSeconds,
      language: subtitles.track.language,
      meta: {
        platform: 'bilibili',
        track: subtitles.track.language,
        isAi: subtitles.track.isAi,
        danmakuCount: danmaku.count,
        danmakuSample: danmaku.sample.slice(0, 10),
        danmakuNote: danmaku.note,
      },
    })
    return await interpretAndRecord(request, runId, up.source.sourceId, up.source.sourceVersion, up.source.title, '视频字幕', snapshotText, subtitles.coverage, subtitles.coverageState, subtitles.track.language, up.source.snapshotId)
  }

  // Duration rejection and metadata failure are terminal for this URL; the other
  // subtitle stages fall back to audio (B2) before declaring failure.
  if (subtitles.stage === 'duration-limit') {
    return persistFailure(request, runId, 'rejected', subtitles.stage, subtitles.note)
  }
  const audioCapable = ['no-track', 'subtitle-empty', 'subtitle-download']
  if (!audioCapable.includes(subtitles.stage)) {
    return persistFailure(request, runId, 'failed', subtitles.stage, subtitles.note)
  }

  // Audio fallback needs the duration: ask the metadata layer once more only if
  // the subtitle path stopped before measuring it (it always measures first).
  const { fetchBilibiliVideoInfo } = await import('@deepseek-ai/dsh-kb-fetch-video')
  let durationSeconds: number
  let title: string
  try {
    const info = await fetchBilibiliVideoInfo(request.url, bilibiliFetcher)
    durationSeconds = info.durationSeconds
    title = info.title
  } catch (error) {
    return persistFailure(request, runId, 'failed', 'metadata', String(error instanceof Error ? error.message : error))
  }

  const audio = await acquireAudioTranscript({
    url: request.url,
    cookiesPath: config.video.cookiesPath,
    durationSeconds,
    coverageFullThreshold: config.video.coverageFullThreshold,
    asr: config.asr,
    ...(fetchers?.asr !== undefined ? { fetcher: fetchers.asr } : {}),
    ...(fetchers?.audioPrepare !== undefined ? { prepareImpl: fetchers.audioPrepare } : {}),
  })
  if (!audio.ok) {
    return persistFailure(request, runId, 'failed', `subtitle:${subtitles.stage}->audio:${audio.stage}`, `字幕不可得（${subtitles.note}）；音频兜底亦失败：${audio.note}`)
  }
  const snapshotText = segmentsToSnapshot(audio.segments)
  const up = store.upsertSource({
    urlOriginal: request.url,
    title,
    snapshotText,
    method: 'audio',
    coverage: audio.coverage,
    coverageState: audio.coverageState,
    durationSeconds,
    language: audio.language,
    meta: { platform: 'bilibili', asrModel: audio.model, asrSeconds: audio.asrSeconds },
  })
  const result = await interpretAndRecord(request, runId, up.source.sourceId, up.source.sourceVersion, title, '音频转写', snapshotText, audio.coverage, audio.coverageState, audio.language, up.source.snapshotId)
  // B2 usage: the measured ASR wall time, actual, provider = local ASR service.
  store.recordUsage({ runId, provider: `asr:${audio.model}`, kind: 'asr-seconds', quantity: audio.asrSeconds, unit: 'seconds', accuracy: 'actual' })
  return result
}

async function ingestWeb(request: KbIngestRequest, runId: string): Promise<KbIngestResult> {
  const { store, config, fetchers } = request
  const page = await fetchWebPage(request.url, config.web, fetchers?.web)
  if (!page.ok) {
    return persistFailure(request, runId, 'failed', `web:${page.stage}`, page.note ?? '网页获取失败')
  }
  const up = store.upsertSource({
    urlOriginal: request.url,
    title: page.title === '' ? request.url : page.title,
    snapshotText: page.text,
    method: 'web',
    coverageState: 'full',
    language: page.language,
    meta: { textLength: page.textLength },
  })
  return await interpretAndRecord(request, runId, up.source.sourceId, up.source.sourceVersion, up.source.title, '网页正文', page.text, null, 'full', page.language, up.source.snapshotId)
}

/** Interpret the snapshot and persist the daily record with usage. */
async function interpretAndRecord(
  request: KbIngestRequest,
  runId: string,
  sourceId: string,
  sourceVersion: number,
  title: string,
  sourceKind: string,
  snapshotText: string,
  coverage: number | null,
  coverageState: 'full' | 'partial' | 'unknown',
  language: string | null,
  snapshotId: string,
): Promise<KbIngestResult> {
  const { store, config } = request
  const artifacts: string[] = [sourceId, snapshotId]

  if (request.skipInterpretation === true) {
    store.finishRun(runId, 'succeeded', artifacts)
    return { outcome: 'reused-run', runId, sourceId }
  }

  const interpretation = await interpretSnapshot({
    snapshotText,
    title,
    sourceKind,
    coveragePercent: coverage === null ? null : coverage * 100,
    coverageState,
    language,
    model: config.model,
    ...(request.fetchers?.model !== undefined ? { fetcher: request.fetchers.model } : {}),
  })
  if (!interpretation.ok) {
    // The content is safely stored and queryable as a source; the briefing is
    // the missing piece and the reason is recorded, never fabricated.
    store.finishRun(runId, 'failed', artifacts, `interpretation:${interpretation.stage}: ${interpretation.note}`)
    return {
      outcome: 'failed',
      runId,
      sourceId,
      stage: `interpretation:${interpretation.stage}`,
      note: interpretation.note,
      status: 'failed',
    }
  }
  store.recordUsage({
    runId,
    provider: `model:${config.model.model}`,
    kind: 'model-tokens',
    quantity: interpretation.usage.totalTokens ?? 0,
    unit: 'tokens',
    accuracy: interpretation.usage.totalTokens === null ? 'unknown' : 'actual',
  })

  const record = store.addDailyRecord({
    sourceId,
    sourceVersion,
    interpretation: interpretation.briefingMarkdown,
    keyClaims: interpretation.briefing.claims,
    coverageState,
    origin: request.origin ?? 'manual',
  })
  artifacts.push(record.recordId)
  await tagRecord(
    store, sourceId, record.recordId, title, record.topics, interpretation.briefingMarkdown, config.model, request.fetchers?.model,
  )
  store.finishRun(runId, 'succeeded', artifacts)
  return {
    outcome: 'interpreted',
    runId,
    reusedRun: false,
    sourceId,
    recordId: record.recordId,
    method: snapshotKindToMethod(sourceKind),
    coverageState,
    coverage: coverage ?? 1,
  }
}

function snapshotKindToMethod(sourceKind: string): 'web' | 'subtitle' | 'audio' {
  if (sourceKind === '视频字幕') return 'subtitle'
  if (sourceKind === '音频转写') return 'audio'
  return 'web'
}

/**
 * D: tag the record's relevance to the user's AI-application direction. Rules
 * run first; when no rule is confident, one model call decides. A tagging
 * failure never fails the ingest — the record stays untagged and the reason
 * is reported, never invented.
 */
async function tagRecord(
  store: KbStore,
  sourceId: string,
  recordId: string,
  title: string,
  topics: readonly string[],
  interpretationMarkdown: string,
  modelConfig: KbModelConfig,
  modelFetcher?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<void> {
  const input = { title, topics, interpretationHead: interpretationMarkdown.slice(0, 800) }
  const ruled = classifyByRules(input)
  if (ruled !== null) {
    saveRelevanceTag(store.database, tagFromVerdict(sourceId, recordId, ruled, 'rule'))
    return
  }
  try {
    const apiKey = resolveModelApiKey(modelConfig.apiKeyEnv)
    if (apiKey === null) throw new Error(`model key env ${modelConfig.apiKeyEnv} is not set`)
    const decided = await classifyByModel(input, {
      baseUrl: modelConfig.baseUrl,
      key: apiKey,
      model: modelConfig.model,
    }, modelFetcher ?? fetch)
    saveRelevanceTag(store.database, tagFromVerdict(sourceId, recordId, decided, 'model'))
  } catch (error) {
    // Tagging is auxiliary: an untagged record is honest, a wrong tag is not.
    console.error(`kb ingest: relevance tagging unavailable for ${sourceId}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Read the model API key from the environment through the declared variable name. */
function resolveModelApiKey(apiKeyEnv: string): string | null {
  const key = process.env[apiKeyEnv]
  return key === undefined || key === '' ? null : key
}

/** Persist the failure as a source record with the failing stage, then finish the run. */
function persistFailure(
  request: KbIngestRequest,
  runId: string,
  status: 'failed' | 'rejected',
  stage: string,
  note: string,
): KbIngestResult {
  const store = request.store
  const up = store.upsertSource({
    urlOriginal: request.url,
    title: `（未取得内容）${request.url}`,
    snapshotText: `【失败说明】stage=${stage}\n${note}\n本记录为失败/拒收说明，不是内容快照，不得生成摘要。`,
    method: platformToMethod(request.url),
    coverageState: 'unknown',
    status,
    failureStage: stage,
    failureNote: note,
  })
  store.finishRun(runId, 'failed', [up.source.snapshotId], `${stage}: ${note}`)
  return { outcome: 'failed', runId, sourceId: up.source.sourceId, stage, note, status }
}

function platformToMethod(url: string): 'web' | 'subtitle' | 'audio' {
  return detectPlatform(url) === 'bilibili' ? 'subtitle' : 'web'
}
