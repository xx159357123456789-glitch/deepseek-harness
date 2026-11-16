/** Shared result and config types for the video fetch module. */

/** The fetch seam all HTTP access goes through; matches the global `fetch`. */
export type KbFetcher = (url: string, init?: RequestInit) => Promise<Response>

/** One timed transcript segment. Times are seconds relative to the source. */
export interface KbTimedSegment {
  readonly start: number
  readonly end: number
  readonly text: string
}

export interface KbVideoFetchConfig {
  /** Netscape-format cookies.txt with the Bilibili login state. */
  readonly cookiesPath: string
  /** Sources longer than this are rejected; the product default is 60 minutes. */
  readonly maxDurationSeconds: number
  /** Coverage below this fraction marks the source partial; default 0.7. */
  readonly coverageFullThreshold: number
}

/** One subtitle track as offered by the player API. */
export interface KbSubtitleTrack {
  readonly language: string
  readonly isAi: boolean
  readonly url: string
}

/** Outcome of the subtitle acquisition path. */
export type KbSubtitleOutcome =
  | {
    readonly ok: true
    /** Bilibili content id, for the danmaku assist fetch. */
    readonly cid: string
    readonly track: KbSubtitleTrack
    readonly segments: readonly KbTimedSegment[]
    readonly coverage: number
    readonly coverageState: 'full' | 'partial'
    readonly durationSeconds: number
    readonly title: string
  }
  | { readonly ok: false; readonly stage: string; readonly note: string }

/** Outcome of the audio-fallback transcription path. */
export type KbAudioOutcome =
  | {
    readonly ok: true
    readonly segments: readonly KbTimedSegment[]
    readonly coverage: number
    readonly coverageState: 'full' | 'partial'
    readonly durationSeconds: number
    readonly asrSeconds: number
    readonly model: string
    readonly language: string
  }
  | { readonly ok: false; readonly stage: string; readonly note: string }

/** Danmaku assist result (never a substitute for subtitles). */
export interface KbDanmakuResult {
  readonly ok: boolean
  readonly count: number
  /** Up to `sampleLimit` danmaku texts for topic cross-checking. */
  readonly sample: readonly string[]
  readonly note: string | null
}

/** ASR endpoint configuration (OpenAI /audio/transcriptions dialect). */
export interface KbAsrConfig {
  readonly baseUrl: string
  readonly model: string
  readonly language: string
  readonly key?: string
}

/** Result of the duration guard. */
export type KbDurationGuardResult =
  | { readonly accepted: true; readonly durationSeconds: number }
  | { readonly accepted: false; readonly durationSeconds: number; readonly note: string }
