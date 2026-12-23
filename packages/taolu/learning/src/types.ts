/**
 * Public vocabulary of the learning center: the chapter catalog, one lesson's
 * material bundle, and the Host Remote request/result types. Types only — no
 * runtime code. Learning content is global read-only: nothing here names a
 * Session, a projection, or a model tool.
 * @module @deepseek-ai/dsh-taolu-learning/types
 */

/** Host-assigned stable chapter identity, e.g. `ch-01`. */
export type ChapterId = string

/** Host-assigned stable lesson identity, the only key a material read accepts. */
export type LessonId = string

/** Stable material分区 identity within one lesson (handout/slides/exercise/solution/skill). */
export type AssetId = string

/** Evidence state of one content item: verified by probing, or still a draft/candidate. */
export type LessonEvidenceState = 'probed' | 'candidate' | 'todo'

/** One catalog row: a chapter of the 16-chapter draft. */
export interface LearningChapter {
  /** Stable chapter identity. */
  readonly id: ChapterId
  /** Localized-neutral chapter title as the draft wrote it. */
  readonly title: string
  /** One-line summary of what the chapter covers. */
  readonly summary: string
  /** Ordered lesson ids belonging to this chapter. */
  readonly lessons: readonly LessonId[]
}

/**
 * One lesson as the catalog presents it. `material` names whether a readable
 * material document exists; the draft chapters carry `todo` lessons that the
 * Host must present as 待补充, never as readable content.
 */
export interface LearningLesson {
  /** Stable lesson identity. */
  readonly id: LessonId
  /** Lesson title. */
  readonly title: string
  /** The chapter this lesson belongs to. */
  readonly chapterId: ChapterId
  /** Evidence state of this lesson's content. */
  readonly evidence: LessonEvidenceState
  /** Whether `lesson` can return a material document for this id. */
  readonly material: boolean
  /** Material分区 identifiers this lesson carries; absent for todo lessons. */
  readonly materials?: readonly LessonMaterialMeta[]
  /** Official-doc provenance entries; absent for todo lessons. */
  readonly sources?: readonly string[]
}

/** One downloadable material分区 declared in the lesson's own metadata. */
export interface LessonMaterialMeta {
  /** Stable分区 identity, unique within the lesson (handout/slides/exercise/solution/skill). */
  readonly assetId: AssetId
  /** The分区's IANA media type; text assets only. */
  readonly kind: 'text/markdown'
  /** Display title of the分区. */
  readonly title: string
}

/** The whole catalog the Host serves. */
export interface LearningCatalog {
  /** Ordered chapters. */
  readonly chapters: readonly LearningChapter[]
  /** Every lesson across chapters, keyed lookup by id. */
  readonly lessons: readonly LearningLesson[]
}

/** Structured payload of one style-prototype lesson (goal/steps/evidence/exercise/terms). */
export interface LearningLessonPreview {
  readonly goalCard: { readonly task: string; readonly why: string; readonly observableDone: string }
  readonly steps: readonly { readonly id: string; readonly title: string; readonly what: string; readonly why: string; readonly success: string }[]
  readonly expectedEvidence: { readonly disclaimer: string; readonly items: readonly { readonly claim: string; readonly source: string; readonly file: string }[] }
  readonly exercise: { readonly fixedInput: string; readonly task: string; readonly checks: readonly string[] }
  readonly terms: readonly { readonly term: string; readonly plain: string }[]
}

/** One resolved material document. */
export interface LearningLessonMaterial {
  /** The lesson the material belongs to. */
  readonly lessonId: LessonId
  /** Material title. */
  readonly title: string
  /** Markdown body of the material; the legacy single-document body. */
  readonly markdown: string
  /** Sections the material lists as still to be completed. */
  readonly todo: readonly string[]
  /** Material分区 the lesson carries; absent for legacy single-document lessons. */
  readonly materials?: readonly LessonMaterialMeta[]
  /** Structured prototype payload; present only on preview lessons. */
  readonly preview?: LearningLessonPreview
}

/** Request for the whole catalog. */
export type LearningCatalogRequest = Record<string, never>

/** Result of `catalog`. */
export type LearningCatalogValue = LearningCatalog

/** Request for one lesson's material. */
export interface LearningLessonRequest {
  /** The lesson id to read. */
  readonly lessonId: LessonId
}

/** Result of `lesson`. */
export type LearningLessonValue = LearningLessonMaterial

/** Request for one material asset: the lesson id and the分区 id, never a path. */
export interface LearningAssetRequest {
  /** The lesson the asset belongs to. */
  readonly lessonId: LessonId
  /** The分区 within the lesson. */
  readonly assetId: AssetId
}

/** One resolved material asset: text only, ready for view or Blob download. */
export interface LearningAssetValue {
  /** The lesson the asset belongs to. */
  readonly lessonId: LessonId
  /** The分区 within the lesson. */
  readonly assetId: AssetId
  /** The分区's media type. */
  readonly mediaType: 'text/markdown'
  /** The download filename derived from both ids; never a server path. */
  readonly downloadName: string
  /** The分区's full text content. */
  readonly content: string
}

/** Request to resolve one lesson's video embed page. */
export type LearningVideoRequest = LearningLessonRequest

/**
 * Result of `video`: a validated embed URL. Only https URLs on
 * player.bilibili.com resolve; every other origin is a refusal, so the client
 * tab never receives a URL it must re-validate.
 */
export interface LearningVideoValue {
  /** The lesson the video belongs to. */
  readonly lessonId: LessonId
  /** The https player.bilibili.com embed URL. */
  readonly embedUrl: string
}