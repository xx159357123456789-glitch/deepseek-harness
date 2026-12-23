/** Read-only learning center: catalog, per-lesson material, and video embed resolution. */
export { loadCatalog, loadLesson, loadLessonAsset, CATALOG_FILE, MAX_MATERIAL_BYTES } from './catalog.ts'
export { validateEmbedUrl, LEARNING_VIDEO_ORIGIN } from './video.ts'
export { LearningError } from './errors.ts'
export { TaoluLearningService } from './service.ts'
export type {
  AssetId, ChapterId, LessonId, LessonEvidenceState, LearningAssetRequest, LearningAssetValue,
  LearningChapter, LearningLesson, LearningCatalog, LearningLessonMaterial, LessonMaterialMeta,
  LearningCatalogRequest, LearningCatalogValue, LearningLessonRequest, LearningLessonValue,
  LearningVideoRequest, LearningVideoValue,
} from './types.ts'