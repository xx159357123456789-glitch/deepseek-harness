/**
 * Wire types of a .science research package. Types only — no runtime code.
 * @module @deepseek-ai/dsh-science-package/types
 */

/** Summary of one session event inside a .science package. */
export interface ScienceEvent {
  /** What happened, as a short stable kind label such as `user_message`. */
  readonly kind: string
  /** ISO-8601 timestamp of the event. */
  readonly at: string
  /** Human-readable one-line summary of the event. */
  readonly summary: string
  /** Optional lossless detail payload. */
  readonly detail?: unknown
}

/** Summary of one tool call and its result inside a .science package. */
export interface ScienceToolCall {
  /** The registered tool name. */
  readonly name: string
  /** ISO-8601 timestamp of the call. */
  readonly at: string
  /** Optional lossless arguments summary. */
  readonly args?: unknown
  /** Optional one-line result summary. */
  readonly resultSummary?: string
}

/** One artifact file as passed to the exporter: path plus raw UTF-8 content. */
export interface ScienceArtifactFile {
  /** Repository-relative or absolute path of the file. */
  readonly path: string
  /** Raw UTF-8 content of the file. */
  readonly content: string
}

/** One artifact entry as stored inside a .science package. */
export interface ScienceArtifact {
  /** Path of the file, verbatim from the export input. */
  readonly path: string
  /** SHA-256 hex digest of the file content. */
  readonly sha256: string
  /** Content size in bytes. */
  readonly bytes: number
}

/** A .science research package, format version 1. */
export interface SciencePackage {
  /** Format version; the importer accepts exactly 1. */
  readonly version: 1
  /** ISO-8601 creation timestamp. */
  readonly createdAt: string
  /** Human-readable package title. */
  readonly title: string
  /** Session event summaries. */
  readonly events: readonly ScienceEvent[]
  /** Tool call and result summaries. */
  readonly tools: readonly ScienceToolCall[]
  /** Artifact manifest with SHA-256 digests. */
  readonly artifacts: readonly ScienceArtifact[]
  /** Source-chain entries; optional and allowed to stay empty. */
  readonly provenance: readonly unknown[]
}

/** Validated shape the importer hands back. */
export type SciencePackageValidated = SciencePackage
