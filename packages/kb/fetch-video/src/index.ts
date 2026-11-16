/**
 * `@deepseek-ai/dsh-kb-fetch-video`: acquisition paths for video sources.
 *
 * Subtitle-first (B1) with mandatory coverage measurement (the KB-M0-002 probe
 * found AI subtitles covering as little as 7% of a video), danmaku as an
 * assist-only corpus (B3), a hard duration cap with persistent rejection
 * records (B4), and audio-fallback transcription against an OpenAI-compatible
 * ASR endpoint (B2, default: the local sherpa-onnx service deployed in B0).
 * Every failure names its stage so the pipeline can persist exactly where
 * acquisition stopped. Registers nothing on any Cordis seam.
 * @module @deepseek-ai/dsh-kb-fetch-video
 */

export {
  cookieHeaderFromNetscapeFile,
  fetchBilibiliSubtitleTracks,
  fetchBilibiliVideoInfo,
  parseSrt,
  parseSubtitleJson,
  type KbBilibiliVideoInfo,
  type KbFetcher,
} from './bilibili-api.ts'
export { computeCoverage, guardDuration } from './coverage.ts'
export { fetchDanmaku } from './danmaku.ts'
export { fetchSubtitles } from './subtitles.ts'
export { acquireAudioTranscript, prepareAudio, transcribeWav, type KbAudioPaths, type KbAudioRequest } from './audio.ts'
export type {
  KbAsrConfig,
  KbAudioOutcome,
  KbDanmakuResult,
  KbDurationGuardResult,
  KbSubtitleOutcome,
  KbSubtitleTrack,
  KbTimedSegment,
  KbVideoFetchConfig,
} from './types.ts'
