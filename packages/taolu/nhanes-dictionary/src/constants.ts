/**
 * The protocol identity of the NHANES dictionary lookup and the dictionary's
 * own field names.
 *
 * The field names are the dictionary's literal header strings as carried by
 * `nhanes-variables.json`; the loader requires every record to carry exactly
 * these seven keys, so a renamed or extended dictionary fails loudly instead
 * of being silently remapped. They live beside the envelope identity so the
 * record types can be derived without importing the package root.
 * @module @deepseek-ai/dsh-nhanes-dictionary/constants
 */

/** Capability name the result envelope declares in its `tool` field. */
export const TAOLU_NHANES_TOOL_NAME = 'taolu_nhanes_dictionary_lookup'

/**
 * Version of the result envelope. A reader refuses a payload whose version
 * differs, so a shape change cannot be mistaken for current data.
 */
export const TAOLU_NHANES_META_VERSION = 1

/** The dictionary's category field (`Laboratory`, `Questionnaire`, ...). */
export const NHANES_CATEGORY_FIELD = '所属 Category'

/** The dictionary's data-module code field (`AA`, `BMX_J`, ...). */
export const NHANES_MODULE_FIELD = '数据模块'

/** The dictionary's variable-name field; the only field matching searches. */
export const NHANES_VARIABLE_NAME_FIELD = '变量名称'

/** The dictionary's short English summary field. */
export const NHANES_SUMMARY_EN_FIELD = '变量简介-英文'

/** The dictionary's Chinese description field. */
export const NHANES_DESCRIPTION_ZH_FIELD = '变量详情-中文'

/** The dictionary's English description field. */
export const NHANES_DESCRIPTION_EN_FIELD = '变量详情-英文'

/** The dictionary's surveyed-population field. */
export const NHANES_POPULATION_FIELD = '变量针对的调查人群'

/** The seven field names the loader requires, in dictionary column order. */
export const NHANES_DICTIONARY_FIELDS: readonly string[] = [
  NHANES_CATEGORY_FIELD,
  NHANES_MODULE_FIELD,
  NHANES_VARIABLE_NAME_FIELD,
  NHANES_SUMMARY_EN_FIELD,
  NHANES_DESCRIPTION_ZH_FIELD,
  NHANES_DESCRIPTION_EN_FIELD,
  NHANES_POPULATION_FIELD,
]
