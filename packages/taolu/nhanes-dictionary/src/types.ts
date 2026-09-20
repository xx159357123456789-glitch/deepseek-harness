/**
 * The NHANES dictionary lookup vocabulary: the deployment configuration, the
 * measured dictionary structure, one bounded match row, and the result
 * envelope that always carries the measured field list and the standing
 * limitations.
 *
 * This module holds only types, so a consumer can name the shapes without
 * importing the file reader of the package root.
 * @module @deepseek-ai/dsh-nhanes-dictionary/types
 */

import { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'

export { NHANES_DICTIONARY_FIELDS, TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'

/** The terminal statuses a lookup result carries. */
export type TaoluNhanesLookupStatus = 'matched' | 'no_match'

/**
 * Every deployment-varying value the lookup reads. All six fields are
 * required: there is no machine or repository default for {@link dataPath},
 * and a deployment that omits a bound fails validation instead of running
 * unbounded.
 */
export interface TaoluNhanesConfig {
  /**
   * Absolute path, or a path this deployment resolves, of the NHANES variable
   * dictionary JSON. Required. The file is read in place, never copied; the
   * path stays on the caller side and results carry the file name only.
   */
  dataPath: string
  /** Upper bound on the dictionary file size in bytes. */
  maxFileBytes: number
  /** Upper bound on records the dictionary may carry. */
  maxRecords: number
  /** Upper bound on the query text one lookup may carry, in characters. */
  maxQueryChars: number
  /** Upper bound on match rows one lookup reports. */
  maxMatches: number
  /** Upper bound on characters retained from one field of one match row. */
  maxFieldChars: number
}

/** Identity and reading cost of the dictionary file one lookup read. */
export interface TaoluNhanesDictionarySource {
  /** File name only; the configured directory stays on the caller side. */
  fileName: string
  /** SHA-256 of the exact bytes the lookup read. */
  sha256: string
  /** Size of the read bytes. */
  bytes: number
  /** Wall-clock milliseconds reading the bytes took. */
  readMs: number
}

/** The structure the loader measured from the dictionary itself. */
export interface TaoluNhanesDictionaryStructure {
  /**
   * Field names measured from the records, in the dictionary's own order. The
   * loader requires exactly the seven known fields, so this list is a
   * measurement the reader confirmed, never a hardcoded constant.
   */
  fields: readonly string[]
  /** Records the dictionary carries. */
  recordCount: number
  /** Distinct values of the variable-name field. */
  distinctVariableNames: number
  /** Distinct values of the data-module field. */
  moduleCount: number
  /** Identity of the file this structure was measured from. */
  source: TaoluNhanesDictionarySource
}

/**
 * One matched record, with every field bounded at {@link TaoluNhanesConfig.maxFieldChars}.
 * A variable name recurring in several modules is one row per record.
 */
export interface TaoluNhanesMatch {
  /** Variable name; the dictionary's `变量名称` value. */
  variableName: string
  /** NHANES category; the dictionary's `所属 Category` value. */
  category: string
  /** Data-module code; the dictionary's `数据模块` value. */
  module: string
  /** English summary; the bounded dictionary's `变量简介-英文` value. */
  summaryEn: string
  /** Chinese description; the bounded dictionary's `变量详情-中文` value. */
  descriptionZh: string
  /** English description; the bounded dictionary's `变量详情-英文` value. */
  descriptionEn: string
  /** Surveyed population; the bounded dictionary's `变量针对的调查人群` value. */
  population: string
  /** Original field names whose retained value was cut at the bound. */
  truncatedFields: readonly string[]
}

/** The matches one query produced before the envelope is assembled. */
export interface TaoluNhanesMatchSet {
  /** Matching records; a name recurring across modules counts per record. */
  matchCount: number
  /** The first reported rows, each bounded; at most `maxMatches` of them. */
  matches: readonly TaoluNhanesMatch[]
  /** Whether matching records exist beyond the reported rows. */
  matchesTruncated: boolean
}

/**
 * Settled result of one lookup, and the answer to exactly one bounded
 * question: which variable names the query matches, and which fields this
 * dictionary actually carries.
 *
 * `matchCount` is a substring count over variable names inside the configured
 * dictionary. Every result — matched or not — carries the measured
 * {@link dictionaryFields} and the standing {@link limitations}, and no field
 * of this envelope may be read as a claim that NHANES data for the query
 * exists: the dictionary carries no cycle, year, dataset file name, or CDC
 * URL, and the lookup fabricates none of them.
 */
export interface TaoluNhanesLookup {
  /** Whether any record matched; `no_match` still carries the full envelope. */
  status: TaoluNhanesLookupStatus
  /** Envelope version; always {@link TAOLU_NHANES_META_VERSION}. */
  metaVersion: typeof TAOLU_NHANES_META_VERSION
  /** Producing capability; always {@link TAOLU_NHANES_TOOL_NAME}. */
  tool: typeof TAOLU_NHANES_TOOL_NAME
  /** The trimmed query the lookup actually ran. */
  query: string
  /** Matching records; never a data-availability claim. */
  matchCount: number
  /** The first reported rows, each bounded; at most `maxMatches` of them. */
  matches: readonly TaoluNhanesMatch[]
  /** Whether matching records exist beyond the reported rows. */
  matchesTruncated: boolean
  /** Field names measured from the dictionary; the seven known ones. */
  dictionaryFields: readonly string[]
  /** The measured structure, including the source file identity. */
  dictionary: TaoluNhanesDictionaryStructure
  /** What this result does not establish; present on every result. */
  limitations: readonly string[]
}
