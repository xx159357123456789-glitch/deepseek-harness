/**
 * Catalog and material loading over the versioned `assets/taolu/learning/`
 * directory. Reads are lesson-id-only: a request never names a path, the Host
 * resolves the id through the catalog it loaded, and every file read is
 * re-checked to stay inside `assetRoot` even after path normalization.
 * @module @deepseek-ai/dsh-taolu-learning/catalog
 */

import { readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { LearningError } from './errors.ts'
import type { LearningAssetValue, LearningCatalog, LearningLesson, LearningLessonMaterial, LearningLessonPreview, LessonMaterialMeta } from './types.ts'

/** The catalog file every deployment loads; ids come from here, never from callers. */
export const CATALOG_FILE = 'catalog.json'

/** Upper bound for one material document in bytes; larger files are refused, not truncated. */
export const MAX_MATERIAL_BYTES = 512 * 1024

/**
 * Load the catalog JSON from an asset root.
 * @param assetRoot - absolute directory holding `catalog.json`.
 * @returns the parsed catalog.
 * @throws LearningError when the file is missing, oversized, or invalid.
 */
export async function loadCatalog(assetRoot: string): Promise<LearningCatalog> {
  if (!isAbsolute(assetRoot)) throw new LearningError('learning/config', 'assetRoot 必须是绝对路径')
  const raw = await readBounded(join(assetRoot, CATALOG_FILE))
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch (error: unknown) {
    throw new LearningError('learning/invalid-catalog', 'catalog.json 不是合法 JSON: ' + String(error instanceof Error ? error.message : error))
  }
  const catalog = await validateCatalog(parsed, assetRoot)
  return catalog
}

/**
 * Read one lesson's material document by catalog-resolved file name.
 * @param assetRoot - absolute directory holding the lesson files.
 * @param catalog - the loaded catalog the id resolves through.
 * @param lessonId - the caller-named id; the only input that reaches resolution.
 * @returns the parsed material.
 * @throws LearningError for an unknown id, a lesson without material, a missing
 *   or oversized file, or a path that escapes `assetRoot`.
 */
export async function loadLesson(assetRoot: string, catalog: LearningCatalog, lessonId: string): Promise<LearningLessonMaterial> {
  const lesson = catalog.lessons.find(candidate => candidate.id === lessonId)
  if (lesson === undefined) throw new LearningError('learning/unknown-lesson', '未知课程 id: ' + JSON.stringify(lessonId))
  if (!lesson.material) throw new LearningError('learning/no-material', '该课程暂无资料（待补充）')
  const file = resolveRooted(assetRoot, lessonMaterialFile(lessonId))
  const raw = await readBounded(file)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch (error: unknown) {
    throw new LearningError('learning/invalid-material', '资料文件不是合法 JSON: ' + String(error instanceof Error ? error.message : error))
  }
  return validateMaterial(parsed, lessonId)
}


/**
 * Read one lesson's material asset by the lesson id and the asset id — never a
 * path. The partition resolves through the lesson's own `materials` metadata,
 * the file read rides the same rooted-and-capped path the material read uses,
 * and the download name derives from both ids, so no server path can reach the
 * client.
 * @param assetRoot - absolute directory holding the lesson files.
 * @param catalog - the loaded catalog the lesson id resolves through.
 * @param lessonId - the caller-named lesson id.
 * @param assetId - the caller-named asset id within the lesson.
 * @returns the asset's text content with its media type and download name.
 * @throws LearningError for an unknown lesson, an unknown asset, a missing or
 *   oversized file, or a path that escapes the root — messages carry no paths.
 */
export async function loadLessonAsset(assetRoot: string, catalog: LearningCatalog, lessonId: string, assetId: string): Promise<LearningAssetValue> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(assetId)) {
    throw new LearningError('learning/unknown-asset', '未知资料分区: ' + JSON.stringify(assetId))
  }
  const lesson = catalog.lessons.find(candidate => candidate.id === lessonId)
  if (lesson === undefined) throw new LearningError('learning/unknown-lesson', '未知课程 id: ' + JSON.stringify(lessonId))
  if (!lesson.material) throw new LearningError('learning/no-material', '该课程暂无资料（待补充）')
  const declared = lesson.materials?.find(candidate => candidate.assetId === assetId)
  if (declared === undefined) throw new LearningError('learning/unknown-asset', '未知资料分区: ' + JSON.stringify(assetId))
  const file = resolveRooted(assetRoot, lessonMaterialFile(lessonId))
  const raw = await readBounded(file)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch (error: unknown) {
    throw new LearningError('learning/invalid-material', '资料文件不是合法 JSON')
  }
  const materials = (parsed as { materials?: unknown }).materials
  if (!Array.isArray(materials)) throw new LearningError('learning/invalid-material', '资料结构缺少 materials')
  const entry = materials.find(candidate => (candidate as { assetId?: unknown })?.assetId === assetId)
  if (entry === undefined) throw new LearningError('learning/unknown-asset', '未知资料分区: ' + JSON.stringify(assetId))
  const body = (entry as { body?: unknown }).body
  const kind = (entry as { kind?: unknown }).kind
  if (typeof body !== 'string' || body.length === 0 || kind !== 'text/markdown') {
    throw new LearningError('learning/invalid-material', '资料分区内容非法')
  }
  // The three sample-project partitions are the lesson's fixed exercise
  // input: their download names are the real file names the reader must save
  // (README.md at the root, greet.js/main.js under src/). Every other asset
  // keeps the derived <lesson>.<asset>.md name; no arbitrary file names or
  // paths are accepted.
  const DOWNLOAD_NAMES: Record<string, string> = {
    'sample-readme': 'README.md',
    'sample-greet': 'greet.js',
    'sample-main': 'main.js',
  }
  const downloadName = DOWNLOAD_NAMES[assetId] ?? (lessonId + '.' + assetId + '.md')
  return { lessonId, assetId, mediaType: 'text/markdown', downloadName, content: body }
}

/**
 * Read one lesson's video field through the same lesson-id-only bounded path
 * the material read uses: the id resolves through the catalog, the file read
 * re-checks the root, and the size cap applies. The no-material refusal is
 * the material refusal's own code, so one client message covers both.
 * @param assetRoot - absolute directory holding the lesson files.
 * @param catalog - the loaded catalog the id resolves through.
 * @param lessonId - the caller-named id; the only input that reaches resolution.
 * @returns the validated embed URL string.
 * @throws LearningError for an unknown id, a lesson without material, a missing
 *   or oversized file, a path that escapes the root, or a missing video field.
 */
export async function loadLessonVideo(assetRoot: string, catalog: LearningCatalog, lessonId: string): Promise<string> {
  // The material read is the boundary pass: its refusals (unknown id, todo
  // lesson, oversized, out-of-root) are exactly the video read's own.
  await loadLesson(assetRoot, catalog, lessonId)
  const file = resolveRooted(assetRoot, lessonMaterialFile(lessonId))
  const raw = await readBounded(file)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch (error: unknown) {
    throw new LearningError('learning/invalid-material', '资料文件不是合法 JSON: ' + String(error instanceof Error ? error.message : error))
  }
  const video = (parsed as { video?: unknown }).video
  if (typeof video !== 'string') throw new LearningError('learning/no-material', '该课程视频待补充')
  return video
}

/** Material file name one lesson id resolves to; the id never reaches a path raw. */
function lessonMaterialFile(lessonId: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(lessonId)) {
    throw new LearningError('learning/unknown-lesson', '非法课程 id: ' + JSON.stringify(lessonId))
  }
  return join('lessons', lessonId + '.json')
}

/**
 * Resolve one relative file under the asset root and refuse escapes. The check
 * runs on the joined-and-normalized absolute path, so a catalog entry carrying
 * `..` segments cannot read outside the root.
 * @param assetRoot - absolute root directory.
 * @param relative - catalog-owned relative file name.
 * @returns the absolute file path.
 * @throws LearningError when the resolved path leaves the root.
 */
function resolveRooted(assetRoot: string, relative: string): string {
  const root = resolve(assetRoot)
  const file = resolve(root, relative)
  if (file !== root && !file.startsWith(root + sep)) {
    throw new LearningError('learning/out-of-root', '资料路径越界: ' + JSON.stringify(relative))
  }
  return file
}

/** Read a file whole, refusing anything over `MAX_MATERIAL_BYTES`. Messages
    carry no path: the client must not learn server-side locations. */
async function readBounded(file: string): Promise<string> {
  let raw: Buffer
  try { raw = await readFile(file) } catch {
    throw new LearningError('learning/invalid-catalog', '学习资产文件缺失或不可读')
  }
  if (raw.byteLength > MAX_MATERIAL_BYTES) {
    throw new LearningError('learning/oversized', '学习资产文件超过 ' + String(MAX_MATERIAL_BYTES) + ' 字节')
  }
  return raw.toString('utf8')
}

/** Structural validation of the parsed catalog; a broken asset fails loud.
    Material lessons' partition/provenance metadata merges from their own
    lesson JSON, the single source of truth for that data. */
async function validateCatalog(parsed: unknown, assetRoot: string): Promise<LearningCatalog> {
  if (typeof parsed !== 'object' || parsed === null) throw new LearningError('learning/invalid-catalog', 'catalog.json 结构非法')
  const { chapters } = parsed as { chapters?: unknown }
  if (!Array.isArray(chapters) || chapters.length === 0) throw new LearningError('learning/invalid-catalog', 'catalog.json 缺少 chapters')
  const lessons: LearningLesson[] = []
  for (const chapter of chapters) {
    if (typeof chapter !== 'object' || chapter === null) throw new LearningError('learning/invalid-catalog', 'chapter 结构非法')
    const c = chapter as { id?: unknown; title?: unknown; summary?: unknown; lessons?: unknown }
    if (typeof c.id !== 'string' || typeof c.title !== 'string' || typeof c.summary !== 'string') {
      throw new LearningError('learning/invalid-catalog', 'chapter 字段非法')
    }
    if (!Array.isArray(c.lessons)) throw new LearningError('learning/invalid-catalog', 'chapter.lessons 非法')
    for (const rawLesson of c.lessons) {
      if (typeof rawLesson !== 'object' || rawLesson === null) throw new LearningError('learning/invalid-catalog', 'lesson 结构非法')
      const l = rawLesson as { id?: unknown; title?: unknown; evidence?: unknown; material?: unknown; materials?: unknown; sources?: unknown }
      if (typeof l.id !== 'string' || typeof l.title !== 'string') throw new LearningError('learning/invalid-catalog', 'lesson 字段非法')
      if (l.evidence !== 'probed' && l.evidence !== 'candidate' && l.evidence !== 'todo') {
        throw new LearningError('learning/invalid-catalog', 'lesson.evidence 非法')
      }
      if (typeof l.material !== 'boolean') throw new LearningError('learning/invalid-catalog', 'lesson.material 非法')
      if (l.material && l.evidence === 'todo') throw new LearningError('learning/invalid-catalog', '待补充课程不得携带资料')
      if (l.materials !== undefined && !Array.isArray(l.materials)) throw new LearningError('learning/invalid-catalog', 'lesson.materials 非法')
      if (l.sources !== undefined && !Array.isArray(l.sources)) throw new LearningError('learning/invalid-catalog', 'lesson.sources 非法')
      lessons.push({
        id: l.id,
        title: l.title,
        chapterId: c.id,
        evidence: l.evidence,
        material: l.material,
        ...(Array.isArray(l.materials)
          ? { materials: l.materials as readonly LessonMaterialMeta[] }
          : {}),
        ...(Array.isArray(l.sources) ? { sources: l.sources as readonly string[] } : {}),
      })
    }
  }
  // Partition and provenance metadata lives in each lesson JSON — the one
  // source of truth — so a material lesson's catalog row is merged from its
  // file rather than duplicated into catalog.json.
  for (const lesson of lessons) {
    if (!lesson.material) continue
    try {
      const file = resolveRooted(assetRoot, lessonMaterialFile(lesson.id))
      const raw = await readBounded(file)
      const parsed = JSON.parse(raw) as { materials?: unknown; sources?: unknown }
      if (Array.isArray(parsed.materials)) {
        ;(lesson as { materials?: unknown }).materials = parsed.materials
      }
      if (Array.isArray(parsed.sources)) {
        ;(lesson as { sources?: unknown }).sources = parsed.sources
      }
    } catch {
      // A lesson whose file cannot be read keeps its catalog row; the read
      // paths (loadLesson/loadLessonAsset) surface the same refusals with
      // their stable codes when a client asks for it.
    }
  }
  return { chapters, lessons }
}

/**
 * Structural validation of one parsed material, in either shape: the legacy
 * single document (title + markdown + todo) or the partitioned lesson (title +
 * a non-empty materials array whose entries each carry assetId/kind/title/body;
 * sources is an optional string array in both).
 * @param parsed - the parsed lesson JSON.
 * @param lessonId - the lesson the material belongs to.
 * @returns the validated material with its partitions and sources.
 * @throws LearningError when neither shape validates.
 */
function validateMaterial(parsed: unknown, lessonId: string): LearningLessonMaterial {
  if (typeof parsed !== 'object' || parsed === null) throw new LearningError('learning/invalid-material', '资料结构非法')
  const m = parsed as { title?: unknown; markdown?: unknown; todo?: unknown; materials?: unknown; sources?: unknown; preview?: unknown }
  if (typeof m.title !== 'string') throw new LearningError('learning/invalid-material', '资料字段非法')
  const legacyShape = typeof m.markdown === 'string' && Array.isArray(m.todo) && !m.todo.some(entry => typeof entry !== 'string')
  const partitionedShape = Array.isArray(m.materials) && m.materials.length > 0 && m.materials.every(entry => {
    const e = entry as { assetId?: unknown; kind?: unknown; title?: unknown; body?: unknown }
    return typeof e.assetId === 'string' && e.kind === 'text/markdown'
      && typeof e.title === 'string' && typeof e.body === 'string' && e.body.length > 0
  })
  if (!legacyShape && !partitionedShape) throw new LearningError('learning/invalid-material', '资料字段非法')
  const previewValid = m.preview === undefined || (typeof m.preview === 'object' && m.preview !== null
    && 'goalCard' in m.preview && 'steps' in m.preview && 'expectedEvidence' in m.preview
    && 'exercise' in m.preview && 'terms' in m.preview)
  if (m.sources !== undefined && (!Array.isArray(m.sources) || m.sources.some(entry => typeof entry !== 'string'))) {
    throw new LearningError('learning/invalid-material', '资料 sources 非法')
  }
  return {
    lessonId,
    title: m.title,
    // A partitioned lesson has no legacy body: the empty string marks it, and
    // the page renders the partitions instead. It is never faked into prose.
    markdown: legacyShape ? m.markdown as string : '',
    todo: legacyShape ? m.todo as readonly string[] : [],
    ...(partitionedShape ? { materials: m.materials as readonly LessonMaterialMeta[] } : {}),
    ...(m.preview !== undefined && previewValid ? { preview: m.preview as LearningLessonPreview } : {}),
    ...(Array.isArray(m.sources) ? { sources: m.sources as readonly string[] } : {}),
  }
}