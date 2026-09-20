/**
 * Execution-level composition of the shipped taolu product: the real Loader
 * boots `dsh-base` + `dsh-web-app` + `dsh-taolu-web`, each entry preset mounts
 * onto a real Session, and the resolved tool set is read from that Session's own
 * catalog.
 *
 * This is the evidence for the REQ-W3-005 capability set: the seven research
 * modules are shared by every entry through the same preset rows, the
 * preset-scoped taolu tools stay with the entries that name them, and no
 * product tool leaks onto the Host plane. The cordis configuration gates anchor
 * their globs at `packages/preset/agent-presets/presets/*` and compare row ids,
 * so neither observes a preset shipped inside a bundle: a Host-tool row left in
 * `cordis.patch.yml` would register its tools for the whole process and every
 * entry would resolve them, with both gates green.
 *
 * Source plane: the Loader imports each row through this spec's own dynamic
 * import, so workspace packages resolve through the tsconfig path map to `src`.
 * Everything else is the product's own machinery — the shipped `dsh.profile`
 * bundle tuple, the three patch files, the four `agent.cordis.yml`
 * compositions, and the module fallback a profile launch heals.
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { healProfilesModuleFallback, loadProfile, mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { dshHomePath, expandHomePath } from '@deepseek-ai/dsh-home-paths'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { TAOLU_COHORT_TOOL_NAME } from '@deepseek-ai/dsh-tool-cohort-dictionary'
import { FAERS_TOOL_NAME } from '@deepseek-ai/dsh-tool-faers'
import { TAOLU_GBD_TOOL_NAME } from '@deepseek-ai/dsh-tool-gbd'
import { TAOLU_GEO_TOOL_NAME } from '@deepseek-ai/dsh-tool-geo'
import { TAOLU_GEO_DATASET_TOOL_NAME } from '@deepseek-ai/dsh-tool-geo-datasets'
import { TAOLU_LIT_TOOL_NAMES } from '@deepseek-ai/dsh-tool-literature'
import { TAOLU_MIMIC_TOOL_NAME } from '@deepseek-ai/dsh-tool-mimic'
import { TAOLU_MR_TOOL_NAME } from '@deepseek-ai/dsh-tool-mr'
import { TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from '@deepseek-ai/dsh-tool-network-pharmacology'
import { TAOLU_QA_TOOL_NAMES } from '@deepseek-ai/dsh-tool-qa'
import { TAOLU_RESEARCH_REPORT_TOOL_NAME } from '@deepseek-ai/dsh-tool-research-report'
import type AgentPresets from '@deepseek-ai/dsh-agent-presets'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/** Diagnostic prefix for profile and Loader failures. */
const BIN = 'taolu-entry-composition'

/** The dsh installation whose dependency closure a profile launch heals. */
const INSTALL_ANCHOR = fileURLToPath(new URL('../../../../apps/cli/package.json', import.meta.url))

/** The four entry compositions this bundle ships. */
const PRESET_ROOT = fileURLToPath(new URL('../presets', import.meta.url))

/** Tool packages the product's entries may compose, and nothing else may. */
const PRODUCT_PACKAGES = [
  '@deepseek-ai/dsh-tool-cohort-dictionary',
  '@deepseek-ai/dsh-tool-faers',
  '@deepseek-ai/dsh-tool-gbd',
  '@deepseek-ai/dsh-tool-geo',
  '@deepseek-ai/dsh-tool-geo-datasets',
  '@deepseek-ai/dsh-tool-literature',
  '@deepseek-ai/dsh-tool-mimic',
  '@deepseek-ai/dsh-tool-mr',
  '@deepseek-ai/dsh-tool-network-pharmacology',
  '@deepseek-ai/dsh-tool-qa',
  '@deepseek-ai/dsh-tool-research-report',
]

/** The research tools REQ-W3-005 shares with every entry. */
const RESEARCH_TOOL_NAMES: readonly string[] = [
  TAOLU_COHORT_TOOL_NAME,
  FAERS_TOOL_NAME,
  TAOLU_GEO_DATASET_TOOL_NAME,
  TAOLU_GEO_TOOL_NAME,
  TAOLU_MIMIC_TOOL_NAME,
  TAOLU_MR_TOOL_NAME,
  TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
  TAOLU_RESEARCH_REPORT_TOOL_NAME,
]

/** The preset-scoped taolu tools: only the entries whose compositions name them carry them. */
const ENTRY_TOOL_NAMES: readonly string[] = [
  TAOLU_GBD_TOOL_NAME,
  ...TAOLU_LIT_TOOL_NAMES,
  ...TAOLU_QA_TOOL_NAMES,
]

/** Every model-facing tool the eleven taolu packages register. */
const PRODUCT_TOOL_NAMES: readonly string[] = [...ENTRY_TOOL_NAMES, ...RESEARCH_TOOL_NAMES]

/** The general stack every entry composes: files, shell, search, skills, plan. */
const GENERAL_STACK: readonly string[] = [
  'ask_user_question', 'todo_write', 'skill', 'present', 'exit_plan_mode',
  'read', 'write', 'edit', 'glob', 'grep', 'web_search', 'web_fetch',
  process.platform === 'win32' ? 'pwsh' : 'bash',
]

/** Cordis fiber state for an entry whose injections resolved. */
const FIBER_ACTIVE = 2

/**
 * One record of the Geo dataset index fixture, in the built JSONL form.
 *
 * Every field the index reader requires for a line is present with an empty
 * value, so the fixture is a record the reader accepts rather than placeholder
 * text a later tool call would have to be kept away from.
 * @returns the fixture record.
 */
function geoDatasetRecord(): Record<string, unknown> {
  return {
    gse: 'GSE000000',
    disease: '',
    diseaseKeywords: [],
    terms: [],
    species: [],
    tissue: '',
    tumorType: '',
    seqTech: '',
    seqType: [],
    hasClinical: false,
    hasPrognosis: false,
    groups: '',
    groupsTruncated: false,
    geoLink: '',
    geo2rLink: '',
    pubmedLink: '',
  }
}

/** Session ids are durable identities; each attempt needs its own. */
let attempts = 0

let ctx: Context
let home: string
let workbookPath: string
let serviceRoot: string
let incompleteServiceRoot: string

/** The variables this spec sets, as they were before the suite ran. */
const saved: Record<
  | 'DSH_HOME'
  | 'NCBI_CONTACT_EMAIL'
  | 'TAOLU_COHORT_DICT_DIR'
  | 'TAOLU_GBD_DATA_PATH'
  | 'TAOLU_GEO_LIBRARY_PATH'
  | 'TAOLU_MIMIC_ICD_CODES_PATH'
  | 'TAOLU_MIMIC_SQL_TEMPLATE_DIR'
  | 'TAOLU_MR_CATALOG_DIR'
  | 'TAOLU_NETPHARM_DATA_ROOT'
  | 'TAOLU_PRESET_ROOT'
  | 'TAOLU_QA_SERVICE_ROOT'
  | 'TAOLU_UPDATE_FEED_ROOT',
  string | undefined
> = {
  DSH_HOME: undefined,
  NCBI_CONTACT_EMAIL: undefined,
  TAOLU_COHORT_DICT_DIR: undefined,
  TAOLU_GBD_DATA_PATH: undefined,
  TAOLU_GEO_LIBRARY_PATH: undefined,
  TAOLU_MIMIC_ICD_CODES_PATH: undefined,
  TAOLU_MIMIC_SQL_TEMPLATE_DIR: undefined,
  TAOLU_MR_CATALOG_DIR: undefined,
  TAOLU_NETPHARM_DATA_ROOT: undefined,
  TAOLU_PRESET_ROOT: undefined,
  TAOLU_QA_SERVICE_ROOT: undefined,
  TAOLU_UPDATE_FEED_ROOT: undefined,
}

/** One booted product composition and the Harness home it owns. */
interface Booted {
  /** Settled Loader root of the shipped bundle tuple. */
  readonly ctx: Context
  /** The temporary Harness home this tree was configured with. */
  readonly home: string
}

/**
 * Boot the shipped product composition: the `taolu` bundle tuple, the profile
 * directory a launch initializes, the module fallback it heals so every
 * bundle-carried package resolves beside the profile, and the three real patch
 * lists mounted through the real Loader.
 * @param presetRoot - value of `TAOLU_PRESET_ROOT`; undefined leaves it unset.
 * @returns the settled Loader root and the home it owns.
 */
async function bootProduct(presetRoot: string | undefined): Promise<Booted> {
  const home = await mkdtemp(join(tmpdir(), 'taolu-entry-composition-'))
  process.env.DSH_HOME = home
  if (presetRoot === undefined) delete process.env.TAOLU_PRESET_ROOT
  else process.env.TAOLU_PRESET_ROOT = presetRoot

  const profile = loadProfile(BIN, 'taolu', INSTALL_ANCHOR, home)
  const rootConfig = join(profile.dir, 'cordis.yml')
  await writeFile(rootConfig, '[]\n')
  // The fallback is what a roster reads the installed workspace packages
  // through when it health-checks a composition; a deployment that names no
  // root discovers none, and this spec's Loader resolves every row through its
  // own importer either way.
  if (presetRoot !== undefined) await healProfilesModuleFallback({ installAnchor: INSTALL_ANCHOR, profile })

  const ctx = new Context()
  ctx.baseUrl = pathToFileURL(profile.dir).href + '/'
  await ctx.plugin(Loader)
  // Source-plane module system: the Loader asks for a plugin by specifier and
  // this test's own dynamic import resolves it, which is where the tsconfig path
  // map turns a workspace package into its `src`. A product launch resolves the
  // same specifiers to built `lib/` through the healed fallback; only the
  // resolver differs, and every plugin below is the real one.
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string): Promise<unknown> {
      return await import(/* @vite-ignore */ specifier) as unknown
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  ctx.provide('dshHomePath', dshHomePath)
  await mountRootInclude(ctx, rootConfig, profile.layers.flatMap(layer => layer.patches))
  await ctx.loader.await()
  return { ctx, home }
}

beforeAll(async () => {
  saved.DSH_HOME = process.env.DSH_HOME
  saved.TAOLU_PRESET_ROOT = process.env.TAOLU_PRESET_ROOT
  saved.TAOLU_GBD_DATA_PATH = process.env.TAOLU_GBD_DATA_PATH
  saved.TAOLU_GEO_LIBRARY_PATH = process.env.TAOLU_GEO_LIBRARY_PATH
  saved.TAOLU_QA_SERVICE_ROOT = process.env.TAOLU_QA_SERVICE_ROOT
  saved.NCBI_CONTACT_EMAIL = process.env.NCBI_CONTACT_EMAIL
  saved.TAOLU_NETPHARM_DATA_ROOT = process.env.TAOLU_NETPHARM_DATA_ROOT
  saved.TAOLU_MIMIC_ICD_CODES_PATH = process.env.TAOLU_MIMIC_ICD_CODES_PATH
  saved.TAOLU_MIMIC_SQL_TEMPLATE_DIR = process.env.TAOLU_MIMIC_SQL_TEMPLATE_DIR
  saved.TAOLU_MR_CATALOG_DIR = process.env.TAOLU_MR_CATALOG_DIR
  saved.TAOLU_COHORT_DICT_DIR = process.env.TAOLU_COHORT_DICT_DIR
  // The preset-scoped deployment inputs start unset: the phases below add them
  // one at a time, so each entry's failure and success is attributed to one
  // variable. The shared research inputs are set here, because every entry
  // mounts those rows and no phase of the matrix can run without them.
  delete process.env.TAOLU_GBD_DATA_PATH
  delete process.env.TAOLU_QA_SERVICE_ROOT

  // The desktop-update-feed row reads its feed root at patch application, so
  // the value must exist before the product boots; an empty published feed is
  // the honest "nothing published yet" state the feed routes answer with.
  updateFeedRootParent = await mkdtemp(join(tmpdir(), 'taolu-entry-feed-'))
  updateFeedRoot = join(updateFeedRootParent, 'installers')
  await mkdir(updateFeedRoot, { recursive: true })
  process.env.TAOLU_UPDATE_FEED_ROOT = updateFeedRoot

  const product = await bootProduct(PRESET_ROOT)
  ctx = product.ctx
  home = product.home

  // Fixtures shaped like a deployment's: plugin activation stats these paths,
  // so they only have to be readable. No tool call runs against a real source in
  // this spec, so their contents are never read; the Geo dataset index fixture
  // is still written in the built JSONL form, which is what the row's reader
  // accepts.
  workbookPath = join(home, 'fixture', 'gbd-classification.xlsx')
  serviceRoot = join(home, 'fixture', 'qa-service')
  incompleteServiceRoot = join(home, 'fixture', 'qa-service-incomplete')
  await mkdir(incompleteServiceRoot, { recursive: true })
  await mkdir(join(serviceRoot, 'src'), { recursive: true })
  await writeFile(workbookPath, 'GBD classification workbook fixture; activation stats this path only.\n')
  for (const module of ['answer', 'docx', 'triage', 'phenotype', 'server', 'store']) {
    await writeFile(join(serviceRoot, 'src', `${module}.ts`), '// qa-service fixture module; activation stats this path only.\n')
  }

  // The research modules' inputs: every activation check on these paths is
  // an existence and size bound, so plain readable files serve.
  const netpharmRoot = join(home, 'fixture', 'network-pharmacology')
  await mkdir(join(netpharmRoot, 'cache'), { recursive: true })
  for (const name of ['TCMSP.xlsx', 'HERB.xlsx', 'SymMap.xlsx', 'BATMAN.xlsx']) {
    await writeFile(join(netpharmRoot, name), 'network-pharmacology fixture; activation stats this path only.\n')
  }
  await writeFile(join(netpharmRoot, 'cache', 'compound_cache.json'), '{}\n')
  const mrRoot = join(home, 'fixture', 'mr')
  await mkdir(mrRoot, { recursive: true })
  for (const name of ['UKB.xlsx', 'EBI.xlsx', 'Finngen-R12.xlsx']) {
    await writeFile(join(mrRoot, name), 'MR catalog fixture; activation stats this path only.\n')
  }
  const cohortRoot = join(home, 'fixture', 'cohort')
  await mkdir(cohortRoot, { recursive: true })
  await writeFile(join(cohortRoot, 'CHARLS.csv'), 'cohort dictionary fixture; activation stats this path only.\n')
  await writeFile(join(cohortRoot, 'CLHLS.xlsx'), 'cohort dictionary fixture; activation stats this path only.\n')
  const mimicDir = join(home, 'fixture', 'mimic')
  const sqlTemplateDir = join(mimicDir, 'sql')
  await mkdir(sqlTemplateDir, { recursive: true })
  await writeFile(join(mimicDir, 'icd_codes.json'), '[]\n')
  const geoLibraryPath = join(home, 'fixture', 'geo', 'geo-datasets.jsonl')
  await mkdir(join(home, 'fixture', 'geo'), { recursive: true })
  await writeFile(geoLibraryPath, `${JSON.stringify(geoDatasetRecord())}\n`)

  process.env.NCBI_CONTACT_EMAIL = 'research@example.com'
  process.env.TAOLU_NETPHARM_DATA_ROOT = netpharmRoot
  process.env.TAOLU_GEO_LIBRARY_PATH = geoLibraryPath
  process.env.TAOLU_MIMIC_ICD_CODES_PATH = join(mimicDir, 'icd_codes.json')
  process.env.TAOLU_MIMIC_SQL_TEMPLATE_DIR = sqlTemplateDir
  process.env.TAOLU_MR_CATALOG_DIR = mrRoot
  process.env.TAOLU_COHORT_DICT_DIR = cohortRoot
}, 300_000)

afterAll(async () => {
  await ctx?.fiber.dispose()
  const restored: (keyof typeof saved)[] = [
    'DSH_HOME', 'NCBI_CONTACT_EMAIL', 'TAOLU_COHORT_DICT_DIR', 'TAOLU_GBD_DATA_PATH',
    'TAOLU_GEO_LIBRARY_PATH', 'TAOLU_MIMIC_ICD_CODES_PATH', 'TAOLU_MIMIC_SQL_TEMPLATE_DIR', 'TAOLU_MR_CATALOG_DIR',
    'TAOLU_NETPHARM_DATA_ROOT', 'TAOLU_PRESET_ROOT', 'TAOLU_QA_SERVICE_ROOT', 'TAOLU_UPDATE_FEED_ROOT',
  ]
  for (const name of restored) {
    if (saved[name] === undefined) Reflect.deleteProperty(process.env, name)
    else process.env[name] = saved[name]
  }
  if (home !== undefined) await rm(home, { recursive: true, force: true })
  if (updateFeedRootParent !== undefined) await rm(updateFeedRootParent, { recursive: true, force: true })
})

/** The session Agent the tool registry routes an executor call through. */
type SessionAgent = NonNullable<Parameters<typeof ctx.tools.execute>[0]['agent']>

/** The feed root fixture directory and its removable temp parent. */
let updateFeedRoot: string | undefined
let updateFeedRootParent: string | undefined

describe('the desktop-update-feed host row', () => {
  // The composition here carries no `webServer` (the CLI app layer owns it),
  // so the row's routes are proven over a real server in the plugin's own
  // spec and end-to-end through the live product (PD-5). What this composition
  // must pin is the wiring: the row ships in the patch and its package rides
  // the bundle's dependencies, so a deployed taolu profile always mounts it.
  it('declares the feed row and its package dependency in the shipped layer', async () => {
    const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
    expect(patch).toContain('id: desktop-update-feed')
    expect(patch).toContain("'@deepseek-ai/dsh-host-desktop-update-feed'")
    expect(patch).toContain('TAOLU_UPDATE_FEED_ROOT')
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(manifest.dependencies['@deepseek-ai/dsh-host-desktop-update-feed']).toBe('workspace:^')
  })
})

/** One settled executor outcome, success or materialized failure. */
type ToolOutcome = Awaited<ReturnType<typeof ctx.tools.execute>>

/** Mount one entry on its own Session, as every product session-creation path does. */
async function mountEntry(entry: string): Promise<{ agent: SessionAgent; toolNames: string[]; productTools: string[] }> {
  attempts += 1
  const handle = await ctx.agents.create({
    sessionId: SessionId(`${entry}-${String(attempts)}`),
    meta: { cwd: process.cwd(), agentPreset: entry },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, entry) },
  })
  const toolNames = ctx.tools.schemas(handle.agent).map(schema => schema.name).sort()
  return { agent: handle.agent, toolNames, productTools: toolNames.filter(name => PRODUCT_TOOL_NAMES.includes(name)) }
}

/** Call counts for executor call ids; each call needs its own identity. */
let executions = 0

/**
 * Issue one real executor call, as the agent loop does for a model tool call.
 * @param name - the tool name the caller asks for.
 * @param agent - the session to route through; undefined reads the global layer.
 * @returns the settled outcome the executor materialized.
 */
async function executeTool(name: string, agent: SessionAgent | undefined): Promise<ToolOutcome> {
  executions += 1
  return await ctx.tools.execute({
    callId: ToolCallId(`entry-scope-${String(executions)}`),
    name,
    arguments: { diseaseOrTopic: 'gout' },
    ...agent === undefined ? {} : { agent },
    signal: new AbortController().signal,
  })
}

/** One refused mount, for the assertions that read its failure instead of its tools. */
async function mountFailure(entry: string): Promise<Error> {
  return await mountEntry(entry).then(
    () => { throw new Error(`${BIN}: ${entry} mounted from a deployment input that cannot work`) },
    (error: unknown) => error as Error,
  )
}

/**
 * Every `code` on a refused mount's failure chain.
 *
 * The roster wraps its own `agent-preset/invalid` around the Loader's row
 * failure, which wraps the plugin's typed error, so a plugin's stable code is
 * the innermost one and the message alone does not carry it. Several refused
 * rows arrive as one `AggregateError`, whose members are the rows' own errors.
 */
function failureCodes(error: unknown): string[] {
  const codes: string[] = []
  const visited = new Set<unknown>()
  const visit = (current: unknown): void => {
    if (!(current instanceof Error) || visited.has(current)) return
    visited.add(current)
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string') codes.push(code)
    if (current instanceof AggregateError) for (const member of current.errors) visit(member)
    visit(current.cause)
  }
  visit(error)
  return codes
}

/** The roster one booted product composition mounts; every roster assertion reads it. */
function rosterOf(context: Context): AgentPresets {
  const presets = context.get('agentPresets')
  if (presets === undefined) throw new Error(`${BIN}: the product composition mounts no agent-presets roster`)
  return presets
}

/** Set one deployment input for the phase that follows. */
function setEnv(name: 'TAOLU_GBD_DATA_PATH' | 'TAOLU_QA_SERVICE_ROOT', value: string): void {
  process.env[name] = value
}

/** The composed rows, with group children flattened. */
function rows(): { id: unknown; name: unknown; disabled: boolean; state: number | undefined }[] {
  return [...ctx.loader.entries()].map(entry => ({
    id: entry.options.id,
    name: entry.options.name,
    disabled: entry.disabled,
    state: entry.fiber?.state,
  }))
}

describe('the entry roster the product ships', () => {
  it('lists exactly the four entries, in entry order, and no coding preset', async () => {
    const roster = await rosterOf(ctx).list()

    expect(roster.map(preset => preset.id)).toEqual(['yunying', 'shouqian', 'fangan', 'shouhou'])
    // A broken preset still lists, so health is what proves each composition's
    // rows resolve from the profile the product launches.
    expect(roster.map(preset => preset.broken)).toEqual([undefined, undefined, undefined, undefined])
    for (const coding of ['standard', 'ptc', 'cordis', 'minimal']) {
      expect(roster.map(preset => preset.id)).not.toContain(coding)
    }
  })

  it('defaults to the entry whose composition names every product tool', () => {
    // The roster's default must let a session created without naming an entry
    // reach the product's whole capability set (REQ-W3-005), so it is the
    // entry whose composition carries every taolu tool.
    expect(rosterOf(ctx).defaultId).toBe('fangan')
  })

  it('reads the bundle\'s own presets and leaves locally authored presets possible', () => {
    expect(rosterOf(ctx).roots).toEqual([
      { path: resolve(PRESET_ROOT), trust: 'system' },
      { path: join(home, '.agent-presets'), trust: 'user' },
    ])
  })
})

/** The four entry compositions this bundle ships, in roster order. */
const ENTRY_IDS = ['yunying', 'shouqian', 'fangan', 'shouhou'] as const

describe('the module-scope row every entry carries', () => {
  it('mounts taolu-module-selection in all four entry compositions', async () => {
    // Read from the compositions themselves rather than from a booted tree:
    // what an entry composition must prove here is that it names the row at
    // all, and the row's effect on a running session is the package's own REAL
    // composition spec. The row publishes no service, so it carries nothing
    // beyond its id and plugin name — no realm, no config.
    for (const entry of ENTRY_IDS) {
      const composition = await readFile(join(PRESET_ROOT, entry, 'agent.cordis.yml'), 'utf8')
      const row = composition.split('\n- id: ').find(block => block.startsWith('taolu-module-selection'))

      expect(row?.split('\n').slice(0, 2).join('\n'), entry).toBe(
        "taolu-module-selection\n  name: '@deepseek-ai/dsh-taolu-module-selection'",
      )
    }
  })

  it('declares the row\'s package in this bundle\'s own dependencies', async () => {
    // `verify-cordis-config` resolves every bare plugin name through the
    // resolver manifest's dependencies, so a row without this entry fails the
    // profile mount rather than the preset.
    const manifest = JSON.parse(
      await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
    ) as { dependencies: Record<string, string> }

    expect(manifest.dependencies['@deepseek-ai/dsh-taolu-module-selection']).toBe('workspace:^')
  })
})

describe('the shipped layers', () => {
  it('registers no taolu Host-tool row and no global product tool', () => {
    // A surviving Host row is the capability leak the plane split exists to
    // prevent: its tools would be global, so an entry that must not have them
    // would resolve them anyway.
    expect(rows().filter(row => PRODUCT_PACKAGES.includes(String(row.name)))).toEqual([])
    expect(rows().filter(row => /^taolu-.*-host$/.test(String(row.id)))).toEqual([])
    expect(ctx.tools.schemas().map(schema => schema.name).filter(name => PRODUCT_TOOL_NAMES.includes(name))).toEqual([])
  })

  it('keeps the settings rows disabled and the two retained rows active', () => {
    const byId = new Map(rows().map(row => [String(row.id), row]))

    for (const id of ['ui-settings-general', 'ui-settings-models', 'ui-settings-plugin-inventory', 'ui-settings-plugins', 'settings']) {
      expect(byId.get(id)?.disabled, id).toBe(true)
    }
    // `ui-settings` provides `settingsScope`/`settingsSchema`, which theme,
    // locale, chat, conversation, and permission hard-inject: disabling it would
    // leave those fibers pending with no error. `ui-agent-preset` is how a
    // session states the entry it runs.
    for (const id of ['ui-settings', 'ui-agent-preset']) {
      expect(byId.get(id)?.disabled, id).toBe(false)
      expect(byId.get(id)?.state, id).toBe(FIBER_ACTIVE)
    }
  })
})

describe('the entry capability matrix', () => {
  it('mounts exactly the shared research set for the two entries that name no preset-scoped taolu tool', async () => {
    // REQ-W3-005: the seven research modules are shared by every entry, and
    // these two compositions name no other taolu row.
    expect((await mountEntry('yunying')).productTools).toEqual([...RESEARCH_TOOL_NAMES].sort())
    expect((await mountEntry('shouhou')).productTools).toEqual([...RESEARCH_TOOL_NAMES].sort())
  })

  it('composes the general stack for every entry', async () => {
    for (const entry of ['yunying', 'shouhou']) {
      const { toolNames } = await mountEntry(entry)
      for (const tool of GENERAL_STACK) expect(toolNames, `${entry}: ${tool}`).toContain(tool)
    }
  }, 60_000)

  it('refuses an entry whose deployment inputs are unset instead of composing it partially', async () => {
    // Both taolu rows validate their configured path at activation, so an unset
    // variable fails the mount, naming the row and the key — never a session
    // that answers from an empty source.
    await expect(mountEntry('shouqian')).rejects.toThrow(/taolu-gbd[\s\S]*dataPath must not be blank/u)
    await expect(mountEntry('fangan')).rejects.toThrow(/taolu-gbd[\s\S]*dataPath must not be blank/u)
  }, 60_000)

  it('reports SOURCE_MISSING when the configured workbook is not there', async () => {
    setEnv('TAOLU_GBD_DATA_PATH', join(home, 'fixture', 'absent.xlsx'))

    for (const entry of ['shouqian', 'fangan']) {
      const failure = await mountFailure(entry)
      expect(failure.message, entry).toMatch(/taolu-gbd[\s\S]*the configured GBD workbook does not exist/u)
      expect(failureCodes(failure), entry).toContain('SOURCE_MISSING')
    }
  }, 60_000)

  it('mounts the shared research set, GBD, and literature once the workbook is readable', async () => {
    setEnv('TAOLU_GBD_DATA_PATH', workbookPath)

    const { productTools } = await mountEntry('shouqian')

    expect(productTools).toEqual([...RESEARCH_TOOL_NAMES, TAOLU_GBD_TOOL_NAME, ...TAOLU_LIT_TOOL_NAMES].sort())
    // The scheme-answer tools stay out of an entry that must not answer from
    // the knowledge base, with the qa-service checkout still unconfigured.
    await expect(mountEntry('fangan')).rejects.toThrow(/taolu-qa[\s\S]*qaServiceRoot must not be blank/u)
  }, 60_000)

  it('reports SERVICE_ROOT_MISSING when the configured checkout lacks its modules', async () => {
    setEnv('TAOLU_QA_SERVICE_ROOT', incompleteServiceRoot)

    const failure = await mountFailure('fangan')

    expect(failure.message).toMatch(/taolu-qa[\s\S]*is not a readable file/u)
    expect(failureCodes(failure)).toContain('SERVICE_ROOT_MISSING')
  }, 60_000)

  it('mounts the whole product set for the entry whose composition names them all', async () => {
    setEnv('TAOLU_QA_SERVICE_ROOT', serviceRoot)

    const { productTools } = await mountEntry('fangan')

    expect(productTools).toEqual([...RESEARCH_TOOL_NAMES, ...ENTRY_TOOL_NAMES].sort())
  }, 60_000)

  it('refuses a tool the entry never names, through the executor itself', async () => {
    setEnv('TAOLU_GBD_DATA_PATH', workbookPath)
    const { agent } = await mountEntry('yunying')

    // The registry resolves the name through the CALLER's view — `get(name,
    // agent)` in `packages/core/tools/src/index.ts:1370` — and the dispatch
    // stage turns an unresolved name into `ToolNotFoundError` before any tool
    // body runs (`:1536-1538`). A catalog that merely omits a schema is not
    // what refuses this call. Two callers reach the executor here: the session
    // that owns the composition, and one that names no agent at all and so
    // reads the global layer — the same call a bypass would have to take.
    const calls = [
      ['session agent', await executeTool(TAOLU_GBD_TOOL_NAME, agent)],
      ['no agent', await executeTool(TAOLU_GBD_TOOL_NAME, undefined)],
    ] as const

    for (const [caller, outcome] of calls) {
      expect(outcome.isError, caller).toBe(true)
      expect(outcome.error?.info, caller).toEqual({ name: 'ToolNotFoundError', code: 'UNKNOWN_TOOL' })
      expect(outcome.error?.message, caller).toContain(`unknown tool "${TAOLU_GBD_TOOL_NAME}"`)
    }
  }, 60_000)

  it('reaches that tool from the entry whose composition names it', async () => {
    setEnv('TAOLU_GBD_DATA_PATH', workbookPath)
    setEnv('TAOLU_QA_SERVICE_ROOT', serviceRoot)
    const { agent } = await mountEntry('fangan')

    const outcome = await executeTool(TAOLU_GBD_TOOL_NAME, agent)

    // The call reached the definition and ran its body: the configured workbook
    // is this spec's placeholder, so the reader refuses it before any PubMed
    // request, and the same call is `UNKNOWN_TOOL` one entry over. The tool's
    // OWN failure code is not assertable yet — `TaoluGbdError` is a bare
    // `Error` subclass (packages/taolu/tool-gbd/src/errors.ts:38), a known open
    // defect — so this leans on the absence of the registry's identity plus the
    // message, and should tighten to that code once the defect is fixed.
    expect(outcome.isError).toBe(true)
    expect(outcome.error?.info?.code).not.toBe('UNKNOWN_TOOL')
    expect(outcome.error?.message).toContain('not readable as a workbook')
  }, 60_000)
})

describe('a deployment that names no preset root', () => {
  let named: Booted

  // Last in the file: this tree runs with `TAOLU_PRESET_ROOT` cleared, and the
  // tree above needs it named for every phase of the matrix. That tree's
  // assertions have all run by the time this boot starts, so it is released
  // first rather than left competing with the second one for the process.
  beforeAll(async () => {
    await ctx?.fiber.dispose()
    named = await bootProduct(undefined)
  }, 300_000)

  afterAll(async () => {
    await named?.ctx.fiber.dispose()
    process.env.TAOLU_PRESET_ROOT = PRESET_ROOT
    if (named !== undefined) await rm(named.home, { recursive: true, force: true })
  })

  it('contributes no root rather than scanning the process working directory', async () => {
    const roster = rosterOf(named.ctx)

    // `scanRoot` reads a root as `resolve(expandHomePath(path))`, and
    // `resolve('')` is the process working directory: a blank configured path
    // would turn wherever this product was launched into a `system`-trusted
    // root and conjure presets out of any directory that happens to hold an
    // `agent.cordis.yml`.
    expect(roster.config.roots).toEqual([])
    expect(roster.roots).toEqual([{ path: join(named.home, '.agent-presets'), trust: 'user' }])
    expect(roster.roots.map(root => resolve(expandHomePath(root.path)))).not.toContain(resolve(process.cwd()))

    // With no root to read, the roster supplies nothing and substitutes
    // nothing: its default entry fails loud at resolution instead of composing
    // a session from an entry the deployment never named.
    await expect(roster.list()).resolves.toEqual([])
    await expect(roster.resolve()).rejects.toThrow(/preset "fangan" not found \(available: none\)/u)
  }, 60_000)
})
