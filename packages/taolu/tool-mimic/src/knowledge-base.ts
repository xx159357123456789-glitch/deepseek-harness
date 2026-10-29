/**
 * The knowledge-base provenance snapshot.
 *
 * The ICD code list and the SQL query templates are deployment knowledge the
 * package reads in place, never copies: the configuration names their paths,
 * and each run's result carries the SHA-256 and byte size of exactly the files
 * it saw. A missing or over-bound file is a stable failure, not a silent
 * omission.
 * @module @deepseek-ai/dsh-tool-mimic/knowledge-base
 */

import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { TaoluMimicError } from './errors.ts'

/** One snapshot entry: a knowledge file's identity as this run saw it. */
export interface KnowledgeBaseSnapshotEntry {
  kind: 'icd_codes' | 'sql_template'
  /** File name within its configured location. */
  name: string
  sha256: string
  bytes: number
}

/** What one run read from the configured knowledge base. */
export interface KnowledgeBaseSnapshot {
  entries: KnowledgeBaseSnapshotEntry[]
  /** The disease names the ICD list carries, bounded and in file order. */
  icdDiseaseNames: string[]
  /** True when the ICD list holds more disease names than the bound retained. */
  icdDiseaseNamesTruncated: boolean
  /** The total number of ICD code entries the list carries across its diseases. */
  icdCodeEntryCount: number
}

/** The knowledge-base configuration one read is bounded by. */
export interface KnowledgeBaseReadPolicy {
  icdCodesPath: string
  sqlTemplateDir: string
  maxIcdCodesBytes: number
  maxIcdDiseaseNames: number
  maxSqlTemplateFiles: number
  maxSqlTemplateBytes: number
}

/**
 * Reads the configured knowledge base in place and hashes what it saw.
 * @param policy - the configured paths and bounds.
 * @returns the snapshot: one entry per file, plus the bounded ICD disease names.
 * @throws {TaoluMimicError} `KNOWLEDGE_BASE_UNAVAILABLE` for a missing or unreadable file.
 * @throws {TaoluMimicError} `SOURCE_OVER_BOUND` for a file above its bound.
 */
export async function readKnowledgeBaseSnapshot(policy: KnowledgeBaseReadPolicy): Promise<KnowledgeBaseSnapshot> {
  const icd = await readIcdCodes(policy)
  const templates = await readSqlTemplates(policy)
  return {
    entries: [icd.entry, ...templates],
    icdDiseaseNames: icd.diseaseNames.names,
    icdDiseaseNamesTruncated: icd.diseaseNames.truncated,
    icdCodeEntryCount: icd.codeEntryCount,
  }
}

async function readIcdCodes(policy: KnowledgeBaseReadPolicy): Promise<{
  entry: KnowledgeBaseSnapshotEntry
  diseaseNames: { names: string[]; truncated: boolean }
  codeEntryCount: number
}> {
  const raw = await readBoundedFile(policy.icdCodesPath, policy.maxIcdCodesBytes, 'icd_codes')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', `the configured ICD code list ${policy.icdCodesPath} is not valid JSON`)
  }
  if (!Array.isArray(parsed)) {
    throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', `the configured ICD code list ${policy.icdCodesPath} is not an array of disease entries`)
  }
  const names: string[] = []
  let codeEntryCount = 0
  for (const disease of parsed) {
    const entry = diseaseEntries(disease)
    if (entry === undefined) {
      throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', `the configured ICD code list ${policy.icdCodesPath} carries a malformed disease entry`)
    }
    if (names.length < policy.maxIcdDiseaseNames) names.push(entry.name)
    codeEntryCount += entry.codeCount
  }
  return {
    entry: {
      kind: 'icd_codes',
      name: basename(policy.icdCodesPath),
      sha256: sha256Hex(raw),
      bytes: Buffer.byteLength(raw),
    },
    diseaseNames: { names, truncated: parsed.length > policy.maxIcdDiseaseNames },
    codeEntryCount,
  }
}

async function readSqlTemplates(policy: KnowledgeBaseReadPolicy): Promise<KnowledgeBaseSnapshotEntry[]> {
  let names: string[]
  try {
    names = await readdir(policy.sqlTemplateDir)
  } catch {
    throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', `the configured SQL template directory ${policy.sqlTemplateDir} is not readable`)
  }
  const templateNames = names.filter(name => name.endsWith('.sql')).sort()
  if (templateNames.length > policy.maxSqlTemplateFiles) {
    throw new TaoluMimicError(
      'SOURCE_OVER_BOUND',
      `the configured SQL template directory holds ${String(templateNames.length)} templates, above the bound of ${String(policy.maxSqlTemplateFiles)}`,
    )
  }
  const entries: KnowledgeBaseSnapshotEntry[] = []
  for (const name of templateNames) {
    const path = join(policy.sqlTemplateDir, name)
    const raw = await readBoundedFile(path, policy.maxSqlTemplateBytes, `SQL template ${name}`)
    entries.push({
      kind: 'sql_template',
      name,
      sha256: sha256Hex(raw),
      bytes: Buffer.byteLength(raw),
    })
  }
  return entries
}

async function readBoundedFile(path: string, maxBytes: number, label: string): Promise<string> {
  let size: number
  try {
    size = (await stat(path)).size
  } catch {
    throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', `the configured ${label} ${path} is not readable`)
  }
  if (size > maxBytes) {
    throw new TaoluMimicError(
      'SOURCE_OVER_BOUND',
      `the configured ${label} ${path} holds ${String(size)} bytes, above the bound of ${String(maxBytes)}`,
    )
  }
  return await readFile(path, 'utf8')
}

/** Validates one ICD disease entry's shape and counts its codes. */
function diseaseEntries(value: unknown): { name: string; codeCount: number } | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.disease_name !== 'string' || record.disease_name.trim() === '') return undefined
  if (!Array.isArray(record.icd_codes)) return undefined
  for (const code of record.icd_codes) {
    if (code === null || typeof code !== 'object' || Array.isArray(code)) return undefined
    const codeRecord = code as Record<string, unknown>
    // The deployed list mixes string codes with bare integers (the no-dot
    // ICD-9 form MIMIC-IV itself stores); a safe integer is a usable code.
    const usable = typeof codeRecord.code === 'string'
      ? codeRecord.code.trim() !== ''
      : typeof codeRecord.code === 'number' && Number.isSafeInteger(codeRecord.code)
    if (!usable) return undefined
  }
  return { name: record.disease_name, codeCount: record.icd_codes.length }
}

function sha256Hex(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

