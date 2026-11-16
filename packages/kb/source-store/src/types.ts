/**
 * Record types for the KB source store, mapped from the handover document §6
 * minimum data contract (SourceRecord / DailyRecord / Run / Usage). Field names
 * follow the repository style; the contract semantics and traceability
 * relations are preserved.
 * @module @deepseek-ai/dsh-kb-source-store
 */

/** How the text content was obtained. The contract fixes this vocabulary. */
export type KbAcquisitionMethod = 'web' | 'subtitle' | 'audio'

/**
 * How much of the source the snapshot covers, as asserted by the fetcher.
 * `partial` must never be displayed or interpreted as complete (contract R05).
 */
export type KbCoverageState = 'full' | 'partial' | 'unknown'

/** Acquisition status, kept separate from merge status. */
export type KbSourceStatus = 'received' | 'available' | 'failed' | 'rejected'

/** One immutable snapshot of one source version. */
export interface KbSourceRecord {
  readonly sourceId: string
  readonly urlOriginal: string
  readonly urlNormalized: string
  readonly platform: string
  readonly title: string
  /** ISO 8601 UTC instant when the source first entered the store. */
  readonly discoveredAt: string
  /** ISO 8601 UTC instant of the fetch that produced this version's snapshot. */
  readonly fetchedAt: string
  /** Stable, immutable snapshot identifier (also the snapshot file stem). */
  readonly snapshotId: string
  /** 1-based version number per normalized URL; bumps when content changes. */
  readonly sourceVersion: number
  /** SHA-256 hex of the snapshot text. */
  readonly contentHash: string
  readonly method: KbAcquisitionMethod
  /** Covered fraction in [0, 1]; null when it cannot be measured. */
  readonly coverage: number | null
  readonly coverageState: KbCoverageState
  readonly status: KbSourceStatus
  /** Pipeline stage that failed, when status is failed or rejected. */
  readonly failureStage: string | null
  /** Failure explanation kept for the user-facing record; null on success. */
  readonly failureNote: string | null
  /** Source duration in seconds when measurable (video/audio). */
  readonly durationSeconds: number | null
  /** Language of the acquired text when known. */
  readonly language: string | null
  readonly meta: Record<string, unknown>
}

/** The briefing-style interpretation of one source version. */
export interface KbKeyClaim {
  readonly claim: string
  /** Where in the snapshot the claim is grounded (timestamp or heading/quote). */
  readonly locator: string
}

export interface KbDailyRecord {
  readonly recordId: string
  readonly sourceId: string
  /** Exact source version the interpretation is bound to. */
  readonly sourceVersion: number
  /** Owning user; the first deployment is single-user (`local`). */
  readonly user: string
  /** Chat message or discovery task that delivered the source. */
  readonly origin: string
  /** Briefing markdown: what/mechanism/uses/limits. */
  readonly interpretation: string
  readonly keyClaims: readonly KbKeyClaim[]
  readonly topics: readonly string[]
  /** Coverage verdict carried into the record so partial never reads as full. */
  readonly coverageState: KbCoverageState
  /** ISO 8601 UTC instant the record became queryable. */
  readonly queryableAt: string
  /** 1 until the nightly merge consumes the record. */
  readonly pendingMerge: boolean
  readonly createdAt: string
}

/** One processing task attempt chain, keyed by idempotency key. */
export interface KbRun {
  readonly runId: string
  readonly idempotencyKey: string
  readonly scope: string
  readonly status: 'running' | 'succeeded' | 'failed'
  readonly attempts: number
  /** Artifact references (snapshot ids, record ids) produced by the run. */
  readonly artifacts: readonly string[]
  readonly error: string | null
  readonly startedAt: string
  readonly finishedAt: string | null
}

/** One measured or estimated resource consumption event. */
export interface KbUsageRecord {
  readonly id: number
  readonly runId: string
  readonly provider: string
  readonly kind: string
  readonly quantity: number
  readonly unit: string
  /** `actual` (provider-reported) | `estimated` | `unknown`; unknown stays unknown. */
  readonly accuracy: 'actual' | 'estimated' | 'unknown'
  readonly currency: string | null
  /** Pricing basis when currency is set (e.g. the price list consulted). */
  readonly costBasis: string | null
  readonly recordedAt: string
}
