/**
 * The module table's two sources of record and the `/modules` grammar.
 *
 * The table repeats values that live elsewhere — the Client's module ids,
 * navigator order, and Chinese display names, the tool packages' protocol
 * names, and the skill root's tree — so every one of those readings is compared
 * here rather than trusted. The comparisons read the sources as text: this
 * package must not acquire a runtime or build edge to the tool packages, and a
 * scraping test fails on exactly the drift a value import would hide.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  everyModuleSelected,
  parseModuleSelection,
  renderModuleSection,
  sameModuleSelection,
  TAOLU_MODULE_GROUPS,
  TAOLU_MODULE_IDS,
  TAOLU_MODULES,
  TAOLU_SKILL_MODULES,
  taoluModule,
  type TaoluModuleGroup,
  type TaoluModuleId,
} from '../src/modules.ts'

/** Read one repository file by its path relative to this spec. */
function source(relative: string): Promise<string> {
  return readFile(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
}

/** Every quoted member of the Client's `TaoluModuleId` union, in declaration order. */
function clientModuleIds(clientModules: string): string[] {
  const union = /export type TaoluModuleId =([\s\S]*?)\n\n/.exec(clientModules)
  if (union === null) throw new Error('the Client module registry declares no TaoluModuleId union')
  return [...(union[1] ?? '').matchAll(/'([\w-]+)'/gu)].map(match => match[1] ?? '')
}

/** The Client navigator's module order, read from its `TAOLU_MODULES` rows. */
function clientModuleOrder(clientModules: string): string[] {
  const rows = /export const TAOLU_MODULES: readonly TaoluModule\[\] = \[([\s\S]*?)\n\]/.exec(clientModules)
  if (rows === null) throw new Error('the Client module registry declares no TAOLU_MODULES table')
  return [...(rows[1] ?? '').matchAll(/id: '([\w-]+)'/gu)].map(match => match[1] ?? '')
}

/** Module id → palette group, read from the Client's `TAOLU_MODULES` rows. */
function clientModuleGroups(clientModules: string): Record<string, string> {
  const rows = /export const TAOLU_MODULES: readonly TaoluModule\[\] = \[([\s\S]*?)\n\]/.exec(clientModules)
  if (rows === null) throw new Error('the Client module registry declares no TAOLU_MODULES table')
  return Object.fromEntries([...(rows[1] ?? '').matchAll(/id: '([\w-]+)', availability: '\w+', group: '([\w-]+)'/gu)]
    .flatMap(match => match[1] === undefined || match[2] === undefined ? [] : [[match[1], match[2]] as const]))
}

/** Module id → localized label key, read from the Client's own mapping. */
function clientLabelKeys(clientModules: string): Record<string, string> {
  const table = /export const MODULE_LABEL_KEYS = \{([\s\S]*?)\n\} as const/u.exec(clientModules)
  if (table === null) throw new Error('the Client module registry declares no MODULE_LABEL_KEYS table')
  return Object.fromEntries([...(table[1] ?? '').matchAll(/^\s{2}'?([\w-]+)'?: '([\w.]+)',$/gmu)]
    .flatMap(match => match[1] === undefined || match[2] === undefined ? [] : [[match[1], match[2]] as const]))
}

/** The Chinese label of every module the Client's locale dictionary names. */
function clientChineseLabels(locales: string): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const match of locales.matchAll(/^ {2}'(module\.[\w.]+)': '(.+)',$/gmu)) {
    // The dictionary carries the Chinese page before the English one, and the
    // Chinese name is the one the workbench presents.
    const id = match[1]
    const label = match[2]
    if (id !== undefined && label !== undefined && labels[id] === undefined) labels[id] = label
  }
  return labels
}

/**
 * The tool names one package's `src/constants.ts` declares as registered: its
 * `*_TOOL_NAMES` tuple when it has one, otherwise its single `*_TOOL_NAME`.
 */
function declaredToolNames(constants: string): string[] {
  const literals = new Map<string, string>()
  for (const match of constants.matchAll(/^export const ([A-Z0-9_]+) = '([^']+)'$/gmu)) {
    const name = match[1]
    const value = match[2]
    if (name !== undefined && value !== undefined) literals.set(name, value)
  }
  const tuple = /^export const [A-Z0-9_]+_TOOL_NAMES = \[([\s\S]*?)\] as const$/mu.exec(constants)
  const names = tuple === null
    ? [...literals.entries()].filter(([constant]) => constant.endsWith('_TOOL_NAME')).map(([, value]) => value)
    : [...(tuple[1] ?? '').matchAll(/[A-Z][A-Z0-9_]*/gu)].map((match) => {
      const value = literals.get(match[0] ?? '')
      if (value === undefined) throw new Error(`tool-name tuple member ${match[0]} has no string constant`)
      return value
    })
  if (names.length === 0) throw new Error('the tool constants file declares no tool name')
  return names
}

/** Owning tool package of every module that names one. */
const TOOL_PACKAGE: Readonly<Partial<Record<TaoluModuleId, string>>> = {
  gbd: 'tool-gbd',
  qa: 'tool-qa',
  bibliometrics: 'tool-literature',
  'network-pharmacology': 'tool-network-pharmacology',
  geo: 'tool-geo',
  mimic: 'tool-mimic',
  faers: 'tool-faers',
  mr: 'tool-mr',
  'cohort-dictionary': 'tool-cohort-dictionary',
  nhanes: 'tool-nhanes-dictionary',
}

describe('the module table', () => {
  it('names exactly the Client registry\'s twelve module ids, in the navigator\'s order', async () => {
    const clientModules = await source('../../../client/ui-taolu-research/src/client/modules.ts')

    expect([...TAOLU_MODULE_IDS].sort()).toEqual([...clientModuleIds(clientModules)].sort())
    expect([...TAOLU_MODULE_IDS]).toEqual(clientModuleOrder(clientModules))
  })

  it('groups every module under the four product groups, exactly as the client registry does', async () => {
    const clientModules = await source('../../../client/ui-taolu-research/src/client/modules.ts')

    expect(TAOLU_MODULE_GROUPS).toEqual({ clinical: '临床', omics: '组学', scheme: '方案', misc: '其他调研' })
    const expected: Record<TaoluModuleId, TaoluModuleGroup> = {
      gbd: 'clinical',
      qa: 'scheme',
      phenotype: 'scheme',
      bibliometrics: 'misc',
      'scheme-design': 'scheme',
      'network-pharmacology': 'omics',
      geo: 'omics',
      mimic: 'clinical',
      faers: 'clinical',
      mr: 'omics',
      'cohort-dictionary': 'clinical',
      nhanes: 'clinical',
    }
    for (const module of TAOLU_MODULES) expect(module.group, module.id).toBe(expected[module.id])
    expect(clientModuleGroups(clientModules)).toEqual(expected)
  })

  it('labels every module with the Chinese name the workbench publishes', async () => {
    const clientModules = await source('../../../client/ui-taolu-research/src/client/modules.ts')
    const labels = clientChineseLabels(await source('../../../client/ui-taolu-research/src/client/locales.ts'))
    const keyed = clientLabelKeys(clientModules)

    for (const module of TAOLU_MODULES) {
      const key = keyed[module.id]
      expect(key, module.id).toBeDefined()
      if (key === undefined) throw new Error(`no client label key for module ${module.id}`)
      expect(module.label, module.id).toBe(labels[key])
    }
  })

  it('owns exactly the tool names its tool package registers', async () => {
    for (const module of TAOLU_MODULES) {
      const toolPackage = TOOL_PACKAGE[module.id]
      if (toolPackage === undefined) {
        // A module with no tool package is a workbench page, not a capability
        // that calls anything, so it must name no tool at all.
        expect(module.tools, module.id).toEqual([])
        continue
      }
      const constants = await source(`../../${toolPackage}/src/constants.ts`)
      expect([...module.tools], module.id).toEqual(declaredToolNames(constants))
    }
  })

  it('gates every skill the skill root registers, and only those', async () => {
    const skills = await source('../../../../assets/taolu/skills/README.md')

    for (const module of TAOLU_MODULES) {
      expect(module.skills.length, module.id).toBeGreaterThan(0)
      for (const skill of module.skills) {
        expect(skills, `${module.id}/${skill}`).toContain(skill)
        expect(TAOLU_SKILL_MODULES[skill], skill).toBe(module.id)
      }
    }
    // The phenotype skill is gated by the standalone `phenotype` module: the
    // scheme-answer pipeline loads it, so a qa-only scope does not see it.
    expect(TAOLU_SKILL_MODULES['phenotype-recommendation']).toBe('phenotype')
    expect(TAOLU_MODULE_IDS).toContain('phenotype')
  })

  it('maps every gated skill to exactly one module', () => {
    const gated = TAOLU_MODULES.flatMap(module => module.skills)

    expect(new Set(gated).size).toBe(gated.length)
    expect(Object.keys(TAOLU_SKILL_MODULES).sort()).toEqual([...gated].sort())
  })

  it('resolves an id to its entry', () => {
    expect(taoluModule('qa').label).toBe('方案答疑')
  })
})

describe('the /modules grammar', () => {
  it('selects every module for `all`', () => {
    expect(parseModuleSelection(' all ')).toEqual({ kind: 'ok', modules: [...TAOLU_MODULE_IDS] })
  })

  it('replaces the whole selection with a comma-separated list, in navigator order', () => {
    expect(parseModuleSelection('mr,gbd , gbd')).toEqual({ kind: 'ok', modules: ['gbd', 'mr'] })
  })

  it('refuses an empty argument, naming the valid ids', () => {
    const parsed = parseModuleSelection('   ')

    expect(parsed.kind).toBe('error')
    expect(parsed.kind === 'error' && parsed.text).toContain('No module id was given.')
    for (const id of TAOLU_MODULE_IDS) expect(parsed.kind === 'error' && parsed.text).toContain(id)
  })

  it('refuses an unknown id and an empty list element, naming the valid ids', () => {
    const unknown = parseModuleSelection('gbd,tcga')
    const empty = parseModuleSelection('gbd,,mr')

    expect(unknown.kind === 'error' && unknown.text).toContain('"tcga" is not a module id')
    expect(empty.kind === 'error' && empty.text).toContain('"" is not a module id')
    for (const parsed of [unknown, empty]) {
      for (const id of TAOLU_MODULE_IDS) expect(parsed.kind === 'error' && parsed.text).toContain(id)
    }
  })

  it('compares selections as sets', () => {
    expect(sameModuleSelection(['gbd', 'mr'], ['mr', 'gbd'])).toBe(true)
    expect(sameModuleSelection(['gbd'], ['gbd', 'mr'])).toBe(false)
    expect(everyModuleSelected(TAOLU_MODULE_IDS)).toBe(true)
    expect(everyModuleSelected(['gbd'])).toBe(false)
  })
})

describe('the taolu:modules section', () => {
  it('contributes nothing while every module is selected', () => {
    expect(renderModuleSection([...TAOLU_MODULE_IDS])).toBe('')
  })

  it('renders the narrowed selection verbatim', () => {
    expect(renderModuleSection(['gbd'])).toBe([
      'This session is scoped to the research modules checked below.',
      '',
      '- GBD 数据库 (gbd): knowledge source 部署 GBD 分类工作簿 + PubMed; skills gbd; tools taolu_gbd_feasibility.',
      '',
      'Answer only from the knowledge sources, skills, and tools listed above. A module that is not listed is out of scope: its data and conclusions are not grounds for an answer, its skills must not be loaded, and its tools must not be called. The tool catalog itself is not reduced by this scope, so a tool being available there does not put it in scope.',
    ].join('\n'))
  })

  it('renders one row per checked module, in navigator order, and no unchecked row', () => {
    const text = renderModuleSection(['mr', 'scheme-design', 'qa', 'phenotype'])

    expect(text.split('\n').filter(line => line.startsWith('- '))).toEqual([
      '- 方案答疑 (qa): knowledge source 飞书答疑库(43) + 飞书表型库(181) + 飞书表型查重; '
      + 'skills scheme-qa-workflow, question-extraction, intent-triage, knowledge-base-qa, research-ticket, phenotype-gene-source; '
      + 'tools qa_answer, qa_triage, qa_phenotype_source, qa_knowledge.',
      '- 表型推荐 (phenotype): knowledge source 表型查重快照（assets/taolu/phenotypes/）+ 飞书表型库正本; '
      + 'skills phenotype-recommendation; tools none.',
      '- 方案设计 (scheme-design): knowledge source assets/scheme/templates/ 46 份模板; skills scheme-design; tools none.',
      '- 孟德尔随机化 (mr): knowledge source 候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR）; skills mr; tools taolu_mr_catalog_search.',
    ])
    expect(text).not.toContain('GBD 数据库')
    expect(text).not.toContain('(geo)')
  })

  it('states the out-of-scope restriction on every narrowed render', () => {
    const restriction = 'its data and conclusions are not grounds for an answer, '
      + 'its skills must not be loaded, and its tools must not be called'

    expect(renderModuleSection(['gbd'])).toContain(restriction)
    expect(renderModuleSection(['gbd'])).toContain('The tool catalog itself is not reduced by this scope')
  })

  it('renders no module row when the selection is empty', () => {
    const text = renderModuleSection([])

    expect(text.split('\n').filter(line => line.startsWith('- '))).toEqual([])
    expect(text).toContain('This session is scoped to the research modules checked below.')
    expect(text).toContain('must not be called')
  })
})
