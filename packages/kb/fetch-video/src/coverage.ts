import type { KbTimedSegment } from './types.ts'

/**
 * Coverage measurement: covered fraction = last segment end / source duration,
 * capped at 1. The KB-M0-002 probe found AI subtitles reaching only 7% and 19%
 * of two samples, so a coverage verdict is mandatory before any interpretation
 * consumes the text. Below the threshold the source is `partial` and the
 * downstream interpretation must not claim whole-video understanding.
 */
export function computeCoverage(
  segments: readonly KbTimedSegment[],
  durationSeconds: number,
  fullThreshold: number,
): { coverage: number; coverageState: 'full' | 'partial' } {
  if (durationSeconds <= 0 || segments.length === 0) return { coverage: 0, coverageState: 'partial' }
  const lastEnd = Math.max(...segments.map(s => s.end))
  const coverage = Math.min(1, Math.max(0, lastEnd / durationSeconds))
  return { coverage, coverageState: coverage >= fullThreshold ? 'full' : 'partial' }
}

/**
 * Duration guard (B4): sources longer than the configured cap are rejected
 * with a persistent explanation record, never silently truncated.
 */
export function guardDuration(
  durationSeconds: number,
  maxDurationSeconds: number,
): { accepted: boolean; note?: string } {
  if (durationSeconds > maxDurationSeconds) {
    const minutes = Math.round(durationSeconds / 60)
    return {
      accepted: false,
      note: `时长 ${minutes} 分钟超过单条上限 ${Math.round(maxDurationSeconds / 60)} 分钟，拒收（可调上限后重试）`,
    }
  }
  return { accepted: true }
}
