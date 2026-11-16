import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { computeCoverage } from './coverage.ts'
import type { KbAsrConfig, KbAudioOutcome, KbFetcher, KbTimedSegment } from './types.ts'

/**
 * B2: audio fallback. The download/convert steps shell out to yt-dlp and
 * ffmpeg (both injectable for tests); the transcription call speaks the
 * OpenAI /audio/transcriptions dialect against the local sherpa-onnx service
 * (B0 default) or any compatible endpoint.
 */

export interface KbAudioPaths {
  /** yt-dlp executable; default `yt-dlp` from PATH. */
  readonly ytDlpPath?: string
  /** ffmpeg executable; default `ffmpeg` from PATH. */
  readonly ffmpegPath?: string
  /** Working directory for the temp audio; defaults to a fresh temp dir. */
  readonly workDir?: string
}

export interface KbAudioRequest {
  readonly url: string
  readonly cookiesPath?: string
  readonly durationSeconds: number
  readonly coverageFullThreshold: number
  readonly asr: KbAsrConfig
  readonly paths?: KbAudioPaths
  readonly fetcher?: KbFetcher
  /** Injectable download+convert step; tests replace the process-boundary work. */
  readonly prepareImpl?: (request: KbAudioRequest) => Promise<{ wavPath: string; cleanup: () => Promise<void> }>
}

interface ExecResult {
  readonly code: number
  readonly stderr: string
}

function execFileAsync(file: string, args: readonly string[], timeoutMs: number): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        reject(new Error(`executable not found: ${file}`))
        return
      }
      resolve({ code: error === null ? 0 : 1, stderr: String(stderr ?? '') })
    })
  })
}

/**
 * Download the best audio-only track and convert it to 16 kHz mono WAV (the
 * format the ASR contract fixes). The conversion avoids the faster-whisper
 * PyAV incompatibility entirely and keeps the upload small.
 */
export async function prepareAudio(request: KbAudioRequest): Promise<{ wavPath: string; cleanup: () => Promise<void> }> {
  const paths = request.paths ?? {}
  const workDir = paths.workDir ?? await mkdtemp(join(tmpdir(), 'kb-audio-'))
  const cleanup = async () => {
    if (paths.workDir === undefined) await rm(workDir, { recursive: true, force: true })
  }
  const ytDlp = paths.ytDlpPath ?? 'yt-dlp'
  const ffmpeg = paths.ffmpegPath ?? 'ffmpeg'
  const rawBase = join(workDir, 'audio')
  const download = await execFileAsync(ytDlp, [
    '-f', 'ba',
    ...(request.cookiesPath !== undefined ? ['--cookies', request.cookiesPath] : []),
    '--no-playlist', '--no-warnings',
    '-o', `${rawBase}.%(ext)s`,
    request.url,
  ], 600_000)
  if (download.code !== 0) {
    await cleanup()
    throw new Error(`yt-dlp audio download failed: ${download.stderr.slice(-400)}`)
  }
  const written = await import('node:fs/promises').then(fs => fs.readdir(workDir))
  const rawFile = written.find(name => name.startsWith('audio.'))
  if (rawFile === undefined) {
    await cleanup()
    throw new Error('yt-dlp reported success but produced no audio file')
  }
  const wavPath = join(workDir, 'audio-16k.wav')
  const convert = await execFileAsync(ffmpeg, [
    '-y', '-loglevel', 'error', '-i', join(workDir, rawFile),
    '-ac', '1', '-ar', '16000', wavPath,
  ], 300_000)
  if (convert.code !== 0) {
    await cleanup()
    throw new Error(`ffmpeg conversion failed: ${convert.stderr.slice(-400)}`)
  }
  return { wavPath, cleanup }
}

/** Send one WAV to the ASR endpoint and return chunk-relative timed segments. */
export async function transcribeWav(
  wavPath: string,
  asr: KbAsrConfig,
  fetcher: KbFetcher,
): Promise<{ segments: KbTimedSegment[]; model: string; language: string }> {
  const fileBuffer = await readFile(wavPath)
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(fileBuffer)]), 'audio.wav')
  form.append('model', asr.model)
  form.append('response_format', 'verbose_json')
  form.append('language', asr.language)
  const headers: Record<string, string> = {}
  if (asr.key !== undefined) headers.Authorization = `Bearer ${asr.key}`
  const response = await fetcher(`${asr.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
    method: 'POST',
    body: form,
    headers,
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300)
    throw new Error(`ASR endpoint HTTP ${response.status}: ${detail}`)
  }
  const payload = await response.json() as {
    text?: string
    model?: string
    language?: string
    segments?: Array<{ start: number; end: number; text: string }>
  }
  const segments = (payload.segments ?? [])
    .map(s => ({ start: s.start, end: s.end, text: s.text.trim() }))
    .filter(s => s.text !== '')
  return { segments, model: payload.model ?? asr.model, language: payload.language ?? asr.language }
}

/**
 * Full audio-fallback acquisition: download, convert, transcribe, measure
 * coverage. Every failure returns a structured outcome naming the stage.
 */
export async function acquireAudioTranscript(request: KbAudioRequest): Promise<KbAudioOutcome> {
  const fetcher = request.fetcher ?? fetch
  let prepared
  try {
    prepared = request.prepareImpl !== undefined ? await request.prepareImpl(request) : await prepareAudio(request)
  } catch (error) {
    return { ok: false, stage: 'audio-download', note: String(error instanceof Error ? error.message : error) }
  }
  try {
    const startedAt = Date.now()
    const transcription = await transcribeWav(prepared.wavPath, request.asr, fetcher)
    const asrSeconds = (Date.now() - startedAt) / 1000
    if (transcription.segments.length === 0) {
      return { ok: false, stage: 'asr-empty', note: 'ASR 运行但未识别到任何语音' }
    }
    const coverage = computeCoverage(transcription.segments, request.durationSeconds, request.coverageFullThreshold)
    return {
      ok: true,
      segments: transcription.segments,
      coverage: coverage.coverage,
      coverageState: coverage.coverageState,
      durationSeconds: request.durationSeconds,
      asrSeconds,
      model: transcription.model,
      language: transcription.language,
    }
  } catch (error) {
    return { ok: false, stage: 'asr-failed', note: String(error instanceof Error ? error.message : error) }
  } finally {
    await prepared.cleanup()
  }
}
