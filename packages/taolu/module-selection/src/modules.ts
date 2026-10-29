/**
 * The twelve research modules a session can be scoped to, and the knowledge
 * source, skills, and tools each one owns.
 *
 * `TAOLU_MODULES` is the single home of what a checked module covers. The
 * module ids are the Client workbench's `TaoluModuleId` members and the order
 * is its navigator order, so the palette, the projection's initial value, and
 * the prompt section list the same twelve modules in the same sequence. Each
 * module's display name is the Chinese name the workbench's own locale
 * dictionary publishes, carrying the module id so a reader can match a row to
 * the palette entry it came from.
 *
 * The knowledge source of every module is the authority
 * `assets/taolu/skills/README.md` records for that module in its hit table.
 * Each module's skills are the tree entries the same table routes its question
 * type to.
 *
 * One membership decision comes from the product rather than from either
 * source. `phenotype-recommendation` is gated by the standalone `phenotype`
 * module, not by `qa`: the skill tree's `phenotype` branch is a gating axis,
 * not only a presentation axis. The scheme-answer pipeline loads the skill,
 * so a session that checks `qa` but not `phenotype` does not see it — that
 * narrowing is the module scope doing its job, and the default all-selected
 * scope keeps both. Tool names are the protocol identities of the packages
 * under `packages/taolu/tool-*`, repeated here rather than imported so that
 * this package acquires no dependency on the tool packages a deployment may
 * not install; the package's specs compare the table against both sources of
 * record.
 *
 * @module @deepseek-ai/dsh-taolu-module-selection/modules
 */

/**
 * Stable identity of one research module. The twelve members are the Client
 * workbench's `TaoluModuleId`, which is what the palette's rows and this
 * session scope address.
 */
export type TaoluModuleId =
  | 'gbd'
  | 'qa'
  | 'phenotype'
  | 'bibliometrics'
  | 'network-pharmacology'
  | 'geo'
  | 'mimic'
  | 'faers'
  | 'mr'
  | 'cohort-dictionary'
  | 'nhanes'
  | 'scheme-design'

/**
 * The presentation group a module is listed under. This is the grouping axis
 * the Client's two-level navigator shares with this table; it is not a second
 * capability vocabulary.
 */
export type TaoluModuleGroup = 'clinical' | 'omics' | 'scheme' | 'misc'

/**
 * The four groups by id, with the Chinese heading each one renders. The ids and
 * their order are the Client navigator's own group axis; the labels are the
 * headings its group bar publishes.
 */
export const TAOLU_MODULE_GROUPS: Readonly<Record<TaoluModuleGroup, string>> = {
  clinical: '临床',
  omics: '组学',
  scheme: '方案',
  misc: '其他调研',
}

/** One research module as the session scope presents it. */
export interface TaoluModule {
  /** The module's palette identity. */
  readonly id: TaoluModuleId
  /** Display name in the prompt section, carrying the module id in parentheses. */
  readonly label: string
  /** The group this module is listed under in the two-level navigator. */
  readonly group: TaoluModuleGroup
  /** The authoritative source this module's answers may cite. */
  readonly knowledgeSource: string
  /** Skill names this module gates; a skill in no module is never gated. */
  readonly skills: readonly string[]
  /** Tool names this module owns. Empty for a module that is a page and calls no tool. */
  readonly tools: readonly string[]
}

/**
 * Every module, in the Client navigator's order. A module whose entry is
 * missing here is outside every session scope: no contribution can gate it and
 * no section row can name it.
 */
export const TAOLU_MODULES: readonly TaoluModule[] = [
  {
    id: 'gbd',
    group: 'clinical',
    label: 'GBD 数据库',
    knowledgeSource: '部署 GBD 分类工作簿 + PubMed',
    skills: ['gbd'],
    tools: ['taolu_gbd_feasibility'],
  },
  {
    id: 'qa',
    group: 'scheme',
    label: '方案答疑',
    knowledgeSource: '飞书答疑库(43) + 飞书表型库(181) + 飞书表型查重',
    skills: [
      'scheme-qa-workflow',
      'question-extraction',
      'intent-triage',
      'knowledge-base-qa',
      'research-ticket',
      'phenotype-gene-source',
    ],
    tools: ['qa_answer', 'qa_triage', 'qa_phenotype_source', 'qa_knowledge'],
  },
  {
    id: 'phenotype',
    group: 'scheme',
    label: '表型推荐',
    knowledgeSource: '表型查重快照（assets/taolu/phenotypes/）+ 飞书表型库正本',
    skills: ['phenotype-recommendation'],
    tools: [],
  },
  {
    id: 'bibliometrics',
    group: 'misc',
    label: '文献计量',
    knowledgeSource: 'PubMed',
    skills: ['literature'],
    tools: [
      'taolu_literature_decompose_topic',
      'taolu_literature_expand_plan',
      'taolu_literature_execute_query',
    ],
  },
  {
    id: 'scheme-design',
    group: 'scheme',
    label: '方案设计',
    knowledgeSource: 'assets/scheme/templates/ 46 份模板',
    skills: ['scheme-design'],
    tools: [],
  },
  {
    id: 'network-pharmacology',
    group: 'omics',
    label: '网络药理',
    knowledgeSource: '部署网络药理资产（TAOLU_NETPHARM_DATA_ROOT）',
    skills: ['network-pharmacology'],
    tools: ['taolu_network_pharmacology_feasibility'],
  },
  {
    id: 'geo',
    group: 'omics',
    label: 'GEO 数据',
    knowledgeSource: 'NCBI GEO 实时查询',
    skills: ['geo'],
    tools: ['taolu_geo_feasibility'],
  },
  {
    id: 'mimic',
    group: 'clinical',
    label: 'MIMIC 可行性',
    knowledgeSource: '部署 MIMIC-IV PostgreSQL（MIMIC_PG_*）',
    skills: ['mimic'],
    tools: ['taolu_mimic_cohort_feasibility'],
  },
  {
    id: 'faers',
    group: 'clinical',
    label: 'FAERS 信号',
    knowledgeSource: '部署 FAERS PostgreSQL（FAERS_PG_*）',
    skills: ['faers'],
    tools: ['taolu_faers_signal_precheck'],
  },
  {
    id: 'mr',
    group: 'omics',
    label: '孟德尔随机化',
    knowledgeSource: '候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR）',
    skills: ['mr'],
    tools: ['taolu_mr_catalog_search'],
  },
  {
    id: 'cohort-dictionary',
    group: 'clinical',
    label: '队列变量字典',
    knowledgeSource: 'CHARLS/CLHLS 变量字典目录（TAOLU_COHORT_DICT_DIR）',
    skills: ['cohort-dictionary'],
    tools: ['taolu_cohort_variable_search'],
  },
  {
    id: 'nhanes',
    group: 'clinical',
    label: 'NHANES 变量字典',
    knowledgeSource: 'NHANES 变量字典 JSON（TAOLU_NHANES_DICT_PATH）',
    skills: ['nhanes'],
    tools: ['taolu_nhanes_dictionary_lookup'],
  },
]

/** Every module id, in navigator order — the selection a session starts with. */
export const TAOLU_MODULE_IDS: readonly TaoluModuleId[] = TAOLU_MODULES.map(module => module.id)

/** Owning module of every skill this scope gates, keyed by skill name. */
export const TAOLU_SKILL_MODULES: Readonly<Record<string, TaoluModuleId>> = Object.fromEntries(
  TAOLU_MODULES.flatMap(module => module.skills.map(skill => [skill, module.id])),
)

/** The valid module ids, as the command's error text lists them. */
const VALID_IDS = TAOLU_MODULE_IDS.join(', ')

/** The suffix every `/modules` error text ends with. */
const USE_ALL = 'Use /modules all to select every module.'

/** Whether one string names a module this build knows. */
function isModuleId(value: string): value is TaoluModuleId {
  return (TAOLU_MODULE_IDS as readonly string[]).includes(value)
}

/**
 * Resolve one module id to its entry.
 * @param id - a module id.
 * @returns the module's entry.
 */
export function taoluModule(id: TaoluModuleId): TaoluModule {
  const module = TAOLU_MODULES.find(candidate => candidate.id === id)
  /* v8 ignore next -- TaoluModuleId is a closed union over TAOLU_MODULES; a missing entry is a compile-time impossibility. */
  if (module === undefined) throw new Error(`unknown taolu module "${id}"`)
  return module
}

/**
 * Whether two selections name the same module set, whatever their order. The
 * comparison is over members rather than sequences: a selection is a set, and
 * two spellings of it must not read as a change.
 * @param left - one selection.
 * @param right - the selection to compare against.
 * @returns whether both select exactly the same ids.
 */
export function sameModuleSelection(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every(id => right.includes(id))
}

/**
 * Whether a selection covers every module this build knows. Ids from a log
 * written by another build name nothing this one can gate, so they cannot
 * narrow the scope either.
 * @param selected - the selection to test.
 * @returns whether every known module is selected.
 */
export function everyModuleSelected(selected: readonly string[]): boolean {
  return TAOLU_MODULE_IDS.every(id => selected.includes(id))
}

/** One `/modules` argument parse: the whole replacement set, or the refusal text. */
export type ModuleSelection =
  | { readonly kind: 'ok'; readonly modules: readonly TaoluModuleId[] }
  | { readonly kind: 'error'; readonly text: string }

/**
 * Parse one `/modules` argument.
 *
 * The grammar is whole-value: `all` selects every module, and a comma-separated
 * id list replaces the selection outright. The result is deduplicated and
 * returned in navigator order, so two spellings of one set fold to one logged
 * value. An empty argument, an unknown id, and an empty list element are
 * refused with the valid ids named, because a scope change the product cannot
 * carry out must reach the user rather than silently selecting nothing.
 * @param rawInput - the text following the command name, exactly as submitted.
 * @returns the replacement selection, or the refusal text.
 */
export function parseModuleSelection(rawInput: string): ModuleSelection {
  const text = rawInput.trim()
  if (text === '') {
    return { kind: 'error', text: `No module id was given. Valid ids: ${VALID_IDS}. ${USE_ALL}` }
  }
  if (text === 'all') return { kind: 'ok', modules: [...TAOLU_MODULE_IDS] }
  const requested = text.split(',').map(part => part.trim())
  const unknown = requested.filter(part => !isModuleId(part))
  if (unknown.length > 0) {
    const named = unknown.map(part => `"${part}"`).join(', ')
    return {
      kind: 'error',
      text: `${named} ${unknown.length === 1 ? 'is not a module id' : 'are not module ids'}. Valid ids: ${VALID_IDS}. ${USE_ALL}`,
    }
  }
  return { kind: 'ok', modules: TAOLU_MODULE_IDS.filter(id => requested.includes(id)) }
}

/** One module's row in the prompt section. */
function renderModuleRow(module: TaoluModule): string {
  const tools = module.tools.length === 0 ? 'none' : module.tools.join(', ')
  return `- ${module.label} (${module.id}): knowledge source ${module.knowledgeSource}; skills ${module.skills.join(', ')}; tools ${tools}.`
}

/** The section's opening line. */
const SECTION_INTRO = 'This session is scoped to the research modules checked below.'

/**
 * The section's closing restriction. The tool catalog is deliberately not
 * trimmed by this scope: the catalog stays stable across selections for request
 * cache reuse, and the skill visibility seam is what narrows advertisement and
 * loading.
 */
const SECTION_RESTRICTION = 'Answer only from the knowledge sources, skills, and tools listed above. '
  + 'A module that is not listed is out of scope: its data and conclusions are not grounds for an answer, '
  + 'its skills must not be loaded, and its tools must not be called. '
  + 'The tool catalog itself is not reduced by this scope, so a tool being available there does not put it in scope.'

/**
 * Render the `taolu:modules` prompt section for one selection.
 *
 * A selection covering every module is the product's default and states no
 * restriction, so it renders the empty string and contributes no section at
 * all — the prompt of a fully scoped session is byte-identical to the prompt
 * before this capability existed.
 * @param selected - the modules this session is scoped to.
 * @returns the complete section text, or `''` when every module is selected.
 */
export function renderModuleSection(selected: readonly string[]): string {
  if (everyModuleSelected(selected)) return ''
  const rows = TAOLU_MODULES.filter(module => selected.includes(module.id)).map(renderModuleRow)
  return [SECTION_INTRO, rows.join('\n'), SECTION_RESTRICTION].filter(part => part !== '').join('\n\n')
}
