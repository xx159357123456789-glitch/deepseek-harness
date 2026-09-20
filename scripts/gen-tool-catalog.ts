/**
 * Generate `docs/tool-catalog.md` from schemas collected by booting each tool
 * plugin. Runtime registration is the source of truth for computed schemas;
 * the manifest is checked against every on-disk `tool-*` package. `--check`
 * verifies the committed artifact. The original decision is recorded in
 * `.agents/notes/archived/process/2026-07-02-tool-schema-catalog.md`.
 */

import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createScope } from '@deepseek-ai/dsh-scope'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SqliteSessionQueryEngine from '@deepseek-ai/dsh-session-query-sqlite'
import GoalService from '@deepseek-ai/dsh-goal'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { type Config as ToolsConfig } from '@deepseek-ai/dsh-tools'
import LocalBashExecutor from '@deepseek-ai/dsh-bash-local'
import * as BashEnvPlugin from '@deepseek-ai/dsh-shell-env'
import { PwshLocalExecutor } from '@deepseek-ai/dsh-pwsh-local'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentLimits, ImageAttachmentRef, SaveImageAttachment, StoredImageAttachment } from '@deepseek-ai/dsh-attachment'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import PlanModeController from '@deepseek-ai/dsh-plan-mode'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as WebSearchExa from '@deepseek-ai/dsh-web-search-exa'
import * as WebFetchLocal from '@deepseek-ai/dsh-web-fetch-http'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentProvider } from '@deepseek-ai/dsh-subagent'
import * as ToolSubagentControl from '@deepseek-ai/dsh-tool-subagent-control'
import * as ToolSubagentListAgents from '@deepseek-ai/dsh-tool-subagent-control/list-agents'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import * as SkillFileSystem from '@deepseek-ai/dsh-skill-filesystem'
import LocalJobRegistry from '@deepseek-ai/dsh-jobs-local'
import * as ToolAskUser from '@deepseek-ai/dsh-tool-ask-user'
import * as ToolBash from '@deepseek-ai/dsh-tool-bash'
import * as ToolPwsh from '@deepseek-ai/dsh-tool-pwsh'
import * as ToolBashPersistent from '@deepseek-ai/dsh-tool-bash-persistent'
import * as ToolPwshPersistent from '@deepseek-ai/dsh-tool-pwsh-persistent'
import CordisHostRunner from '@deepseek-ai/dsh-cordis-host-runner'
import * as ToolCordis from '@deepseek-ai/dsh-tool-cordis'
import * as ToolPresent from '@deepseek-ai/dsh-tool-present'
import * as ToolFs from '@deepseek-ai/dsh-tool-fs'
import * as ToolFsSearch from '@deepseek-ai/dsh-tool-fs-search'
import * as ToolStrReplaceEditor from '@deepseek-ai/dsh-tool-str-replace-editor'
import TerminalSessionService from '@deepseek-ai/dsh-terminal'
import * as ToolPty from '@deepseek-ai/dsh-tool-terminal'
import * as ToolGbd from '@deepseek-ai/dsh-tool-gbd'
import * as ToolLiterature from '@deepseek-ai/dsh-tool-literature'
import * as ToolQa from '@deepseek-ai/dsh-tool-qa'
import * as ToolMimic from '@deepseek-ai/dsh-tool-mimic'
import * as ToolFaers from '@deepseek-ai/dsh-tool-faers'
import * as ToolGeo from '@deepseek-ai/dsh-tool-geo'
import * as ToolGeoDatasets from '@deepseek-ai/dsh-tool-geo-datasets'
import * as ToolMr from '@deepseek-ai/dsh-tool-mr'
import * as ToolNetworkPharmacology from '@deepseek-ai/dsh-tool-network-pharmacology'
import * as ToolCohortDictionary from '@deepseek-ai/dsh-tool-cohort-dictionary'
import * as ToolTcga from '@deepseek-ai/dsh-tool-tcga'
import * as ToolResearchReport from '@deepseek-ai/dsh-tool-research-report'
import * as ToolGoal from '@deepseek-ai/dsh-tool-goal'
import * as ToolSchedule from '@deepseek-ai/dsh-schedule'
import Lsp from '@deepseek-ai/dsh-lsp'
import * as ToolLsp from '@deepseek-ai/dsh-tool-lsp'
import * as ToolSkill from '@deepseek-ai/dsh-tool-skill'
import * as ToolSessionQuery from '@deepseek-ai/dsh-tool-session-query'
import * as ToolTasks from '@deepseek-ai/dsh-tool-jobs'
import type TeamService from '@deepseek-ai/dsh-experimental-agent-team'
import * as ToolTeam from '@deepseek-ai/dsh-experimental-tool-agent-team'
import * as ToolTodo from '@deepseek-ai/dsh-tool-todo'
import * as ToolSubagent from '@deepseek-ai/dsh-tool-subagent'
import { registerListSubagentModels } from '../packages/subagent/tool-subagent/src/list-models.ts'
import * as ToolWeb from '@deepseek-ai/dsh-tool-web'
import VmWorkflowEngine from '@deepseek-ai/dsh-workflow-worker-thread'
import * as ToolRalph from '@deepseek-ai/dsh-tool-ralph'
import * as ToolWorkflow from '@deepseek-ai/dsh-tool-workflow'
import { githubSlug } from './verify-md-links.ts'

/** Attachment seam marker that makes the attachments-conditional `read_image` schema harvestable. */
class CatalogAttachmentStore extends AttachmentStore {
  readonly imageLimits: ImageAttachmentLimits = Object.freeze({
    maxImageBytes: 1,
    maxImagesPerMessage: 1,
    maxMessageImageBytes: 1,
    maxImagePixels: 1,
    maxImageDimension: 1,
    mediaTypes: Object.freeze(['image/png'] as const),
  })

  override validateImage(_input: SaveImageAttachment): Promise<void> {
    return Promise.reject(new Error('gen-tool-catalog: attachment validation is unreachable during schema harvest'))
  }

  override saveImage(_input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    return Promise.reject(new Error('gen-tool-catalog: attachment writes are unreachable during schema harvest'))
  }

  override readImage(_ref: ImageAttachmentRef): Promise<StoredImageAttachment> {
    return Promise.reject(new Error('gen-tool-catalog: attachment reads are unreachable during schema harvest'))
  }
}

const root = resolve(import.meta.dirname, '..')
const OUT = 'docs/tool-catalog.md'

/**
 * Register the descriptor needed to mount schema-producing consumers. Declares
 * the full capability set of the shipped in-process providers so consumers
 * mount under their shipped defaults (tool-subagent's default numeric maxDepth
 * requires `depthLimit`).
 */
function registerCatalogSubagentProvider(ctx: Context, name: string): void {
  const provider: SubagentProvider = {
    name,
    capabilities: { agentOptions: true, outputSchema: true, depthLimit: true, toolFilter: true, persona: true },
    inheritsParentContext: false,
    start: () => Promise.reject(new Error('tool-catalog provider cannot start a child')),
    // Declared so consumers configured for continuable background mode mount.
    prepareContinuable: () => Promise.reject(new Error('tool-catalog provider cannot prepare a child')),
  }
  ctx.subagents.registerProvider(provider)
}

/** The `src` modules `@deepseek-ai/dsh-tool-qa` checks for at activation. */
const SERVICE_MODULES = ['answer', 'docx', 'triage', 'phenotype', 'server', 'store'] as const

/**
 * The checkout `@deepseek-ai/dsh-tool-qa`'s harvest activates against.
 *
 * `qaServiceRoot` is a deployment value with no repository default, so this
 * harvest uses `TAOLU_QA_SERVICE_ROOT` when the environment sets it. Otherwise
 * it writes a scratch checkout holding the six `src` modules activation stats:
 * activation only checks that those files exist and imports none of them, so no
 * deployment's knowledge, rules, or data is read either way. The scratch
 * directory is returned for the caller to remove.
 * @returns the checkout path, and the scratch directory to remove (if any).
 */
function resolveQaServiceRoot(): { root: string; scratch?: string } {
  const configured = process.env.TAOLU_QA_SERVICE_ROOT?.trim() ?? ''
  if (configured !== '') return { root: configured }
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-tool-catalog-qa-'))
  mkdirSync(join(scratch, 'src'), { recursive: true })
  for (const module of SERVICE_MODULES) writeFileSync(join(scratch, 'src', `${module}.ts`), '')
  return { root: scratch, scratch }
}

/** Minted child-scope keys for packages whose tools are never global. */
const catalogChildScopes = new WeakMap<Context, Agent>()

/**
 * Install one scope-local tool package into an agent-like child scope for
 * schema harvest, without starting a model, Agent loop, or persistence backend.
 * @param ctx - catalog context owning the scope.
 * @param mountScoped - package installer for the scoped context.
 * @param key - agent-like scope key exposed to the package's scope selector.
 * @param inject - services the package installer must await before mounting.
 */
async function mountCatalogChildScope(
  ctx: Context,
  mountScoped: (childCtx: Context) => void,
  key: Agent = { id: SessionId('tool-catalog-child') } as Agent,
  inject: string[] = ['tools', 'systemPrompt', 'subagents'],
): Promise<void> {
  await ctx.plugin(Object.assign((inner: Context) => {
    mountScoped(createScope(inner, key).ctx)
  }, { inject }))
  catalogChildScopes.set(ctx, key)
}

/**
 * Tool package plus its hand-maintained boot recipe. The caller mounts the
 * prompt and registry; each recipe supplies only package-specific seams and
 * config, while `dir` participates in the completeness check.
 */
export interface ToolPackage {
  /** The npm package name, used as the catalog section heading. */
  pkg: string
  /** The `packages/<group>/<dir>` leaf name — matched by the completeness guard. */
  dir: string
  /**
   * Repo-relative implementation source linked per harvested tool. Packages
   * whose tools share one plugin may use a string; split plugins map each tool
   * name to its own source.
   */
  source: string | Readonly<Record<string, string>>
  /** Services or owning runtimes the package requires at execution time. */
  requires: string[]
  /** Session events or other visible state the tools write or affect. */
  writes: string[]
  /** Additional model-visible names shipped by example/app config. */
  shippedNames?: string[]
  /** Plug the injected seams + the tool plugin onto a context that already
   * carries `systemPrompt` + `tools`. */
  mount: (ctx: Context) => Promise<void>
  /** Agent-like scope key whose tool view is catalogued instead of the global view. */
  scope?: (ctx: Context) => Agent
  /**
   * Config for the caller's `ToolRuntime` mount. The registry itself ships a
   * model-facing tool (`run_code`, registered under a non-native `mode`), so
   * ITS catalog entry boots the registry in the mode that exposes it;
   * every other entry uses the default (native) registry.
   */
  toolsConfig?: ToolsConfig
  /**
   * A deployment note rendered after the package's tools, for a fact that
   * booting the package alone cannot show. The registered tool NAME can be a
   * load-time config (`tool-subagent`'s `toolName`), so one package may appear
   * under several names across deployments — the boot yields the package
   * DEFAULT, and this note records the shipped alternatives the model sees.
   */
  note?: string
}

/**
 * The boot manifest: every shipped tool package (a `tool-*` leaf under
 * `packages/`). Ordered by package name (the render order); the completeness
 * guard proves it is exhaustive against the on-disk glob.
 */
const TOOL_PACKAGES: ToolPackage[] = [
  {
    pkg: '@deepseek-ai/dsh-tool-ask-user',
    dir: 'tool-ask-user',
    source: 'packages/interaction/tool-ask-user/src/index.ts',
    requires: ['ctx.tools', 'ctx.userQuestions'],
    writes: ['tool/call', 'tool/result after a UI/provider answers the question'],
    async mount(ctx) {
      await ctx.plugin(UserQuestionService)
      await ctx.plugin(ToolAskUser)
    },
    note:
      'ask_user_question pauses the tool call until the active UI provider returns a human answer.',
  },
  {
    pkg: '@deepseek-ai/dsh-tools',
    dir: 'tools',
    source: 'packages/core/tools/src/ptc.ts',
    requires: ['ctx.tools', 'ctx.codeRuntime (execution time)', 'ctx.systemPrompt'],
    writes: ['tool/call', 'one tool/ptc-dispatch-start + tool/ptc-dispatch pair per bridged sub-call', 'tool/result'],
    // The registry's OWN tool: run_code exists only under a non-native mode
    // (the registry registers it in its constructor; the code runtime is read
    // at assembly/execution time, so the schema harvest needs none mounted).
    toolsConfig: { mode: 'ptc' },
    async mount() {},
    note:
      'Owned by the tool registry as a reserved transport outside filterable capability layers under `mode: ptc` / `mode: both` (see the PTC mode Agent Note). Under `ptc` it is the registry\'s only wire contribution; the other visible capabilities are declared in a generated SDK section in the loaded runtime\'s language, and a program calls them through bindings scheduled under the native concurrency contract (submission-ordered starts and policy; concurrency-safe bodies overlap up to `maxParallelSubCalls`) that re-enter the complete guarded tool pipeline and link each nested execution to this outer result.',
  },
  {
    pkg: '@deepseek-ai/dsh-plan-mode',
    dir: 'plan-mode',
    source: 'packages/plan/plan-mode/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.userQuestions (execution time, opportunistic)'],
    writes: ['tool/call', 'plan/mode inactive on an approved review', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(PlanModeController, { section: 'Tool catalog schema harvest.' })
    },
    note:
      'exit_plan_mode stays in the model-facing schema while planning is inactive so transitions add no tool-catalog churn on top of the plan-policy change. Its execute path rejects calls outside plan mode; in plan mode it presents the plan over the user-questions seam (approve / keep planning with feedback), and approval logs plan mode inactive at the step boundary.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-bash',
    dir: 'tool-bash',
    source: 'packages/shell/tool-bash/src/index.ts',
    requires: ['ctx.tools', 'ctx.shell', 'ctx.systemPrompt', 'ctx.shellEnv', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(LocalSubprocessRuntime)
      await ctx.plugin(BashEnvPlugin)
      await ctx.plugin(LocalBashExecutor)
      await ctx.plugin(ToolBash)
    },
    note:
      'The bash tool is the model-facing consumer of the bash executor seam. A `run_in_background` run registers with the generic `ctx.jobs` runtime and is collected/stopped through the `job_*` tools from `@deepseek-ai/dsh-tool-jobs`; the `enableRunInBackground` config (default true) removes the parameter entirely when disabled.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-present',
    dir: 'tool-present',
    source: 'packages/fs/tool-present/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs', 'ctx.sessionProjections'],
    writes: ['tool/call', 'deliverables/presented after a successful final result', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(LocalFileSystem)
      await ctx.plugin(ToolPresent)
    },
    note: 'Deliveries belong to the calling Session; Web ui-deliverables supplies source-file opening and cards.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-pwsh',
    dir: 'tool-pwsh',
    source: 'packages/shell/tool-pwsh/src/index.ts',
    requires: ['ctx.tools', 'ctx.shell', 'ctx.systemPrompt', 'ctx.shellEnv', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The pwsh tool consumes the bash executor seam; the schema harvest
      // mounts the pwsh-local implementation so the inject resolves without
      // executing anything (registration never spawns a process).
      await ctx.plugin(LocalSubprocessRuntime)
      await ctx.plugin(BashEnvPlugin)
      await ctx.plugin(PwshLocalExecutor)
      await ctx.plugin(ToolPwsh)
    },
    note:
      'The pwsh tool is the PowerShell-dialect consumer of the bash executor seam for Windows compositions (a PowerShell executor such as `@deepseek-ai/dsh-pwsh-local` backs `ctx.shell`); it mirrors the bash tool call-for-call minus sandbox controls — `run_in_background` runs register with the generic `ctx.jobs` runtime and are collected/stopped through the `job_*` tools, and the managed `DSH_*` environment comes from `@deepseek-ai/dsh-shell-env`. Each call runs in a fresh process (no persistent PTY session), with native `C:\\...` paths and `$env:NAME` variables.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-cordis',
    dir: 'tool-cordis',
    source: 'packages/extensions/tool-cordis/src/index.ts',
    requires: ['ctx.tools', 'ctx.dynamicCordisRunner'],
    writes: ['tool/call', 'tool/result', 'process-local dynamic package lifecycle'],
    async mount(ctx) {
      await ctx.plugin(CordisHostRunner)
      await ctx.plugin(ToolCordis)
    },
    note:
      'Not in any shipped tree (a deliberate opt-in — dynamic package code reaches the real runtime, see .agents/notes/implemented/feature/2026-07-08-self-referential-cordis-toolset.md). The toolset injects `ctx.dynamicCordisRunner` from `@deepseek-ai/dsh-cordis-host-runner`, which owns the definition registry and the vm sandbox; a composition missing it never activates the tools. A running package may register ADDITIONAL model-visible tools until it is stopped, undefined, or DSH restarts; a full changed request header logs those tool-set changes.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-bash-persistent',
    dir: 'tool-bash-persistent',
    source: 'packages/shell/tool-bash-persistent/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'an owning Agent at execution time'],
    writes: ['tool/call', 'PTY shell state', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(TerminalSessionService)
      await ctx.plugin(ToolBashPersistent)
    },
    note:
      'One owner-isolated persistent bash tool; deployment composition supplies the PTY backend and may override the model-facing environment description.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-pwsh-persistent',
    dir: 'tool-pwsh-persistent',
    source: 'packages/shell/tool-pwsh-persistent/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'an owning Agent at execution time'],
    writes: ['tool/call', 'PTY shell state', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(TerminalSessionService)
      await ctx.plugin(ToolPwshPersistent)
    },
    note:
      'One owner-isolated persistent pwsh tool, the Windows counterpart of the persistent bash tool; deployment composition supplies a pwsh-dialect PTY backend and may override the model-facing environment description.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-str-replace-editor',
    dir: 'tool-str-replace-editor',
    source: 'packages/fs/tool-str-replace-editor/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs'],
    writes: ['tool/call', 'fs/observed after view presence/absence, edit absence, or successful mutation', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(LocalFileSystem)
      await ctx.plugin(ToolStrReplaceEditor)
    },
    note:
      'Standalone view/create/unique literal replace/line insert tool over the filesystem seam; it composes with any shell or terminal API.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-fs',
    dir: 'tool-fs',
    source: 'packages/fs/tool-fs/src/index.ts',
    requires: ['ctx.tools', 'ctx.fs', 'ctx.systemPrompt', 'ctx.attachments (image-tool registration)', 'ctx.llm + an image-capable route (image-tool execution)'],
    writes: ['tool/call', 'fs/write-intent or fs/edit-intent for mutations', 'fs/observed after read presence/absence or successful file operation', 'durable attachment (read_image)', 'tool/result'],
    async mount(ctx) {
      // The tool needs `fs`; the bare provider is sufficient because policy
      // changes behavior, not schema shape. The catalog seam marker opts into
      // the attachments-conditional image schema without attachment I/O.
      await ctx.plugin(LocalFileSystem)
      await ctx.plugin(CatalogAttachmentStore)
      await ctx.plugin(ToolFs)
    },
    note:
      'The read-before-write/edit policy is added by `@deepseek-ai/dsh-fs-observation-policy` (an `fs/*` event-gate plugin, no schema change); a deployment that loads these tools is expected to also load it. The image tool is not registered without `ctx.attachments`; its schema is route-independent, and execution refuses unless the exact routed model declares image input.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-fs-search',
    dir: 'tool-fs-search',
    source: 'packages/fs/tool-fs-search/src/index.ts',
    requires: ['ctx.tools', 'ctx.subprocess', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The tools inject `subprocess` (search spawns the packaged ripgrep
      // binary through the seam, not ctx.fs); registration itself never
      // spawns, so the real local service is inert here. `ctx.spillStore` is
      // optional (read via ctx.get) and does not affect the schemas, so no
      // spill backend is mounted.
      await ctx.plugin(LocalSubprocessRuntime)
      await ctx.plugin(ToolFsSearch, { sampleOverCapGlobResults: true })
    },
    note:
      'glob and grep are unconditional discovery tools that spawn the packaged ripgrep binary (`@vscode/ripgrep`) through ctx.subprocess as ordinary foreground calls (never background jobs) — no host `rg` install and no shell layer. The catalog uses `sampleOverCapGlobResults: true`; deployments must choose that behavior explicitly. Capped results save the complete formatted list through the optional ctx.spillStore backend; returned locators are follow-up-readable/searchable when the backend exposes local paths in co-located deployments.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-gbd',
    dir: 'tool-gbd',
    source: 'packages/taolu/tool-gbd/src/tool.ts',
    requires: ['ctx.tools', 'ctx.web', 'ctx.sessionProjections', 'a workbook readable at the configured dataPath (activation)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // `dataPath` is required with no default and activation only stats the
      // configured source, so the harvest owns one scratch workbook under the
      // OS temp directory instead of reading any deployment's classified data.
      const scratch = join(tmpdir(), `dsh-tool-catalog-gbd-${String(process.pid)}`)
      mkdirSync(scratch, { recursive: true })
      const dataPath = join(scratch, 'GBD.xlsx')
      writeFileSync(dataPath, '')
      await ctx.plugin(WebRuntime)
      try {
        await ctx.plugin(ToolGbd, {
          // The bound set `dsh-taolu-web` ships; `maxQueryChars` is the one bound
          // the harvested schema states, in the parameter description.
          dataPath,
          maxWorkbookBytes: 4194304,
          maxWorkbookRows: 5000,
          maxRowColumns: 8,
          maxCellChars: 512,
          maxQueryChars: 500,
          maxMatchCandidates: 8,
          pubmedBaseUrl: ToolGbd.PUBMED_EUTILS_BASE_URL,
          pubmedRequestTimeoutMs: 15000,
          pubmedMaxRetries: ToolGbd.MAX_PUBMED_RETRIES,
          pubmedMaxArticles: 2,
          pubmedMaxTitleChars: 512,
          pubmedMaxAbstractChars: 4096,
          pubmedMaxSourceChars: 256,
          pubmedMaxResponseChars: 524288,
        })
      } finally {
        // Activation only stats this source, so the directory leaves with the
        // mount rather than accumulating one tree per run in the OS temp directory.
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'The workbook path is required with no default and belongs to the deployment, so the catalog boots a scratch source file under the OS temp directory — activation only stats it — with the bounds `dsh-taolu-web` ships; `maxQueryChars` is the one bound the harvested parameter description states. The harvest reads no workbook content and issues no PubMed request; a deployment supplies its own path and bounds.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-literature',
    dir: 'tool-literature',
    source: 'packages/taolu/tool-literature/src/tool.ts',
    requires: ['ctx.tools', 'ctx.web', 'ctx.sessionProjections', 'the optional NCBI_API_KEY at execution time for a higher request rate'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates the bounds and registers both contributions; it
      // reads no source and issues no PubMed request, so the harvest needs no
      // fixture beyond the fetch provider the tool injects.
      await ctx.plugin(WebRuntime)
      await ctx.plugin(ToolLiterature, {
        // The bound set `dsh-taolu-web` ships; `maxQueryChars` is the one bound
        // the harvested schema states, in the parameter description.
        pubmedBaseUrl: ToolLiterature.PUBMED_EUTILS_BASE_URL,
        pubmedApiKey: '',
        pubmedRequestTimeoutMs: 15000,
        pubmedMaxRetries: ToolLiterature.MAX_PUBMED_RETRIES,
        pubmedMaxTopArticles: 10,
        pubmedMaxSimilarTopics: 3,
        pubmedMaxTitleChars: 512,
        pubmedMaxSourceChars: 256,
        pubmedMaxResponseChars: 524288,
        maxQueryChars: 300,
      })
    },
    note:
      'The PubMed endpoint needs no deployment input; `maxQueryChars` is the one bound the harvested parameter description states, and it is the request bound the tool enforces. `pubmedApiKey` is optional and only raises the request rate limit — it is never persisted, and the model-facing result states which rate mode the run used.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-qa',
    dir: 'tool-qa',
    source: 'packages/taolu/tool-qa/src/tool.ts',
    requires: ['ctx.tools', 'ctx.sessionProjections', 'a qa-service checkout readable at the configured qaServiceRoot (activation)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      const { root: qaServiceRoot, scratch } = resolveQaServiceRoot()
      try {
        await ctx.plugin(ToolQa, {
          // The bound set `dsh-taolu-web` ships; these are the bounds the
          // harvested parameter descriptions state.
          qaServiceRoot,
          maxTextChars: 30000,
          maxAnswerItems: 64,
          maxKnowledgeEntries: 256,
          maxPmids: 128,
          maxFieldChars: 4096,
          maxAnswerFileBytes: 67108864,
        })
      } finally {
        // The scratch checkout exists only so activation's file check passes.
        if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'The qa-service checkout belongs to the deployment: `qaServiceRoot` is required with no default and this catalog uses `TAOLU_QA_SERVICE_ROOT` when the environment sets it, otherwise a scratch checkout whose six `src` modules are empty. Activation only checks that those files exist and imports nothing, so the harvest reads no checkout\'s knowledge, rules, or data, and calls no service function. The four tools are one endpoint function each; this adapter adds no classification, retrieval, gating, or answer assembly of its own.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-mimic',
    dir: 'tool-mimic',
    source: 'packages/taolu/tool-mimic/src/tool.ts',
    requires: ['ctx.tools', 'the configured ICD code list, SQL template directory, and MIMIC_PG_* variables (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds only and never opens a connection or reads
      // the knowledge base, so the harvest boots the bound set `dsh-taolu-web`
      // ships with scratch path strings; no file is created or read.
      const scratch = join(tmpdir(), `dsh-tool-catalog-mimic-${String(process.pid)}`)
      mkdirSync(scratch, { recursive: true })
      try {
        await ctx.plugin(ToolMimic, {
          connectionEnvPrefix: 'MIMIC_PG',
          sourceId: 'mimic-local',
          sourceLocator: 'mimic://configured-source',
          sourceVersion: 'MIMIC-IV 3.0',
          icdCodesPath: join(scratch, 'icd_codes.json'),
          sqlTemplateDir: join(scratch, 'sql'),
          sslMode: 'require',
          connectTimeoutMs: 5000,
          statementTimeoutMs: 30000,
          maxConcurrentCalls: 2,
          maxIcdCodesBytes: 33554432,
          maxIcdDiseaseNames: 256,
          maxSqlTemplateFiles: 32,
          maxSqlTemplateBytes: 1048576,
        })
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'Credentials travel under MIMIC_PG_* and are read at call time; the ICD list and SQL templates are read in place per call and hashed into the result provenance. The funnel count statement is one parameterized aggregate CTE whose step counts are monotonically non-increasing; a count is reported only when every step executed, and the reported count is never a qualified sample size.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-faers',
    dir: 'tool-faers',
    source: 'packages/taolu/tool-faers/src/tool.ts',
    requires: ['ctx.tools', 'FAERS_PG_* connection variables at call time'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds only; the connection is opened per call
      // from the configured environment prefix, so the harvest boots the
      // preset bound set and touches no database.
      await ctx.plugin(ToolFaers, {
        connectionEnvPrefix: 'FAERS_PG',
        maxRows: 200,
        maxQueryChars: 500,
        requestTimeoutMs: 30000,
      })
    },
    note:
      'Credentials travel under FAERS_PG_* and are read at call time with no fallback to other prefixes; the statements are compile-time constants with bound values, and an unreachable database fails the call instead of answering with an empty success. Report counts are not incidence rates and support no causal or signal claims.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-geo',
    dir: 'tool-geo',
    source: 'packages/taolu/tool-geo/src/tool.ts',
    requires: ['ctx.tools', 'ctx.sessionProjections', 'network access to the two allowlisted NCBI origins at call time'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds and the allowlist; the harvest boots the
      // preset bound set and issues no request.
      await ctx.plugin(ToolGeo, {
        ncbiEmail: 'tool-catalog@example.org',
        requestTimeoutMs: 15000,
        cacheTtlMs: 604800000,
        maxSamples: 5000,
        maxMatrixBytes: 33554432,
        userAgent: 'DSH-Tool-Geo',
      })
    },
    note:
      'Both NCBI origins are allowlist-checked on every request inside the package; the contact email travels with the user-agent token as NCBI asks, and a deployment states its own address. One series is checked per call and the sample-structure answer is reported with its source URL.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-geo-datasets',
    dir: 'tool-geo-datasets',
    source: 'packages/taolu/tool-geo-datasets/src/tool.ts',
    requires: ['ctx.tools', 'ctx.sessionProjections', 'a built JSONL index readable at the configured libraryPath (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates the bounds and that `libraryPath` is non-blank; it
      // stats and reads nothing, so the harvest boots the bound set
      // `dsh-taolu-web` ships with a path no file backs.
      await ctx.plugin(ToolGeoDatasets, {
        libraryPath: join(tmpdir(), `dsh-tool-catalog-geo-datasets-${String(process.pid)}.jsonl`),
        maxLibraryBytes: 201326592,
        maxRecords: 200000,
        maxTerms: 8,
        maxTermChars: 64,
        maxMatches: 50,
        cacheTtlMs: 3600000,
      })
    },
    note:
      'The JSONL index belongs to the deployment: `libraryPath` is required with no default, and this catalog names a path under the OS temp directory that no file backs — activation only validates the bounds and that the path is non-blank, and the index is read on the first call and retained for `cacheTtlMs`. The bounds are the set `dsh-taolu-web` ships; `maxTerms` and `maxTermChars` are the two the harvested parameter description states.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-mr',
    dir: 'tool-mr',
    source: 'packages/taolu/tool-mr/src/tool.ts',
    requires: ['ctx.tools', 'three outcome-catalog workbooks readable under the configured catalogDir (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds only and reads no catalog, so the harvest
      // boots the preset bound set with a scratch directory string.
      const scratch = join(tmpdir(), `dsh-tool-catalog-mr-${String(process.pid)}`)
      mkdirSync(scratch, { recursive: true })
      try {
        // Activation stats the three configured catalogs, so the harvest owns
        // three empty stand-ins; workbook content is read only at call time.
        for (const name of ['UKB.xlsx', 'EBI.xlsx', 'Finngen-R12.xlsx']) {
          writeFileSync(join(scratch, name), '')
        }
        await ctx.plugin(ToolMr, {
          catalogDir: scratch,
          maxFileBytes: 67108864,
          maxRows: 250000,
          maxQueryChars: 512,
          maxMatches: 64,
        })
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'The three outcome catalogs (UKB/EBI/Finngen) belong to the deployment and are read in place per call under per-call bounds; this is catalog retrieval only — exposure-side lookup, instrument extraction, harmonization, and effect estimation stay outside. Per-catalog license presence is reported and is absent in the catalogs themselves.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-network-pharmacology',
    dir: 'tool-network-pharmacology',
    source: 'packages/taolu/tool-network-pharmacology/src/tool.ts',
    requires: ['ctx.tools', 'the configured read-only network-pharmacology asset directory (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds only; the asset root is read in place per
      // call, so the harvest boots the preset bound set with a scratch path.
      const scratch = join(tmpdir(), `dsh-tool-catalog-netpharm-${String(process.pid)}`)
      mkdirSync(join(scratch, 'cache'), { recursive: true })
      try {
        // Activation locates each source workbook by name, so the harvest owns
        // empty stand-ins; workbook content is read only at call time.
        for (const name of [
          '网药药物名称-TCMSP-20240618.xlsx',
          '网药药物名称-HERB-20260217.xlsx',
          '网药药物名称-SymMap-20260217.xlsx',
          '网药药物名称-BATMAN2.0-20260217.xlsx',
        ]) {
          writeFileSync(join(scratch, name), '')
        }
        writeFileSync(join(scratch, 'cache', 'compound_cache.json'), '{}')
        await ctx.plugin(ToolNetworkPharmacology, {
          dataRoot: scratch,
          maxFileBytes: 8388608,
          maxRows: 20000,
          maxQueryChars: 200,
          maxMatches: 50,
          requestTimeoutMs: 120000,
        })
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'Two evidence levels are reported separately: a name-level hit only states that the name appears in a source row, and target-level evidence comes only from sources whose measured header row contains target columns — a source without one is never degraded into "no targets". The asset root belongs to the deployment and is read in place per call.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-cohort-dictionary',
    dir: 'tool-cohort-dictionary',
    source: 'packages/taolu/tool-cohort-dictionary/src/tool.ts',
    requires: ['ctx.tools', 'ctx.sessionProjections', 'the configured CHARLS/CLHLS dictionary directory (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation validates bounds only; the dictionaries are read in place
      // per call, so the harvest boots the preset bound set with a scratch path.
      const scratch = join(tmpdir(), `dsh-tool-catalog-cohort-dict-${String(process.pid)}`)
      mkdirSync(scratch, { recursive: true })
      try {
        // Activation inspects both dictionary files, so the harvest owns two
        // empty stand-ins; dictionary content is read only at call time.
        writeFileSync(join(scratch, 'CHARLS.csv'), '')
        writeFileSync(join(scratch, 'CLHLS.xlsx'), '')
        await ctx.plugin(ToolCohortDictionary, {
          dataDir: scratch,
          maxFileBytes: 4194304,
          maxRecords: 10000,
          maxQueryChars: 200,
          maxMatches: 20,
        })
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'CHARLS licensing forbids commercial use and redistribution while this platform is presales (REQ-W3-002, owner-accepted risk), and CLHLS carries no registered evidence; every result states both facts alongside the scope limitation, and the dictionaries are read in place per call.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-tcga',
    dir: 'tool-tcga',
    source: 'packages/taolu/tool-tcga/src/tool.ts',
    requires: ['ctx.tools', 'ctx.sessionProjections', 'the configured TCGA clinical data root (call time)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Activation checks the declared value's shape only; the clinical data
      // root is read in place per call, so the harvest boots a scratch path.
      const scratch = join(tmpdir(), `dsh-tool-catalog-tcga-${String(process.pid)}`)
      mkdirSync(scratch, { recursive: true })
      try {
        await ctx.plugin(ToolTcga, { dataDir: scratch })
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
    },
    note:
      'Admission to the TCGA clinical corpus is user-authorized (REQ-W3-001) while privacy classification is still pending (REQ-PRESALES-006); the tool therefore reports file-level metadata only — file name, sheet label, clinical record rows, and the match basis — never patient-level rows, and both statements travel with every result.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-research-report',
    dir: 'tool-research-report',
    source: 'packages/taolu/tool-research-report/src/tool.ts',
    requires: ['ctx.tools'],
    writes: ['tool/call', 'tool/result.meta with the report envelope the client card renders'],
    async mount(ctx) {
      // The tool is a pure validator over protocol constants: activation reads
      // no source and holds no state, so the harvest mounts it bare.
      await ctx.plugin(ToolResearchReport)
    },
    note:
      'The terminal step of one multi-library research round, submitted once after the per-library research tools settle: one entry per examined library of the closed roster (gbd, bibliometrics, geo, nhanes, mr, mimic, faers, tcga) with its status, evidence count, and summary, and a reason for every failed or not-executed library. The package is a pure validator — it reads no external source, holds no state, and every bound (roster, field bounds, and the 64 KiB serialized envelope) is a protocol constant rather than a deployment choice — so the package has no config to record. The validated report is persisted on the result metadata the client session card renders.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-terminal',
    dir: 'tool-terminal',
    source: 'packages/terminal/tool-terminal/src/index.ts',
    requires: ['ctx.tools', 'ctx.terminals', 'ctx.systemPrompt', 'ctx.jobs at call time for run_in_background'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(TerminalSessionService)
      await ctx.plugin(ToolPty)
    },
    note:
      'The six terminal tools are opt-in and complement one-shot shell/filesystem tools. `terminal_send(run_in_background: true)` registers with `ctx.jobs`; TUI, named key sequences, BEL, resize, auto-start, and cross-agent sharing are absent from the schema.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-goal',
    dir: 'tool-goal',
    source: 'packages/goal/tool-goal/src/index.ts',
    requires: ['ctx.tools', 'ctx.agents', 'ctx.goals', 'ctx.systemPrompt', 'a calling Agent in an authorized open turn'],
    writes: ['tool/call', 'goal/change for mutations', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(GoalService)
      await ctx.plugin(ToolGoal)
    },
    note:
      'create, edit, pause, and resume require direct-human root authority; complete and blocked also accept the exact current goal round. The default blocked lower bound is three admitted rounds.',
  },
  {
    pkg: '@deepseek-ai/dsh-schedule',
    dir: 'schedule',
    source: 'packages/schedule/schedule/src/tools.ts',
    requires: ['ctx.tools', 'ctx.sessions', 'Session persistence', 'a future live root Agent'],
    writes: ['tool/call', 'schedule/change create or delete', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(SessionStore)
      const session = ctx.sessions.create(SessionId('tool-catalog-schedule'))
      const agent = { id: session.id, session } as Agent
      await mountCatalogChildScope(ctx, (childCtx) => {
        ToolSchedule.registerScheduleTools(ctx, childCtx, agent, () => {})
      }, agent, ['tools', 'systemPrompt'])
    },
    scope: ctx => catalogChildScopes.get(ctx) as Agent,
    note:
      'Registered only inside live root Agent scopes created after the opt-in Schedule plugin loads. '
      + 'Version 1 accepts after_seconds, explicit absolute at, and bounded fixed-rate every_seconds, '
      + 'and discloses session-local delivery; '
      + 'management reads and mutations require the shared Session persistence barrier.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-lsp',
    dir: 'tool-lsp',
    source: 'packages/lsp/tool-lsp/src/index.ts',
    requires: ['ctx.tools', 'ctx.lsp', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The tool registers from the seam alone; the schema does not depend on any provider.
      await ctx.plugin(Lsp)
      await ctx.plugin(ToolLsp)
    },
    note:
      'The lsp tool keeps provider selection and language-server subprocesses behind ctx.lsp, so its model-visible schema stays stable across providers. Requires a registered provider (e.g. `@deepseek-ai/dsh-lsp-stdio`) at runtime; without one, a query returns the structured `LSP_UNAVAILABLE` error rather than changing the schema.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-ralph',
    dir: 'tool-ralph',
    source: 'packages/workflow/tool-ralph/src/index.ts',
    requires: ['ctx.tools', 'ctx.workflowEngine', 'ctx.subagents', 'ctx.systemPrompt', 'a calling Agent (exec.agent parents every fresh round)'],
    writes: ['tool/call', 'tool/result', 'workflow and child session events during execution'],
    async mount(ctx) {
      await ctx.plugin(SubagentRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.plugin(VmWorkflowEngine, { provider: 'mock' })
      await ctx.plugin(ToolRalph, { subagentProvider: 'mock' })
    },
    note:
      'A fixed foreground workflow starts one fresh structured child per round; the model selects only the immutable objective and an optional round cap.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-skill',
    dir: 'tool-skill',
    source: 'packages/skill/tool-skill/src/index.ts',
    requires: ['ctx.tools', 'ctx.agents', 'ctx.skills'],
    writes: ['tool/call', 'tool/result', 'user/message replacement catalogs via agent.inject()'],
    async mount(ctx) {
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(SkillRegistry)
      await ctx.plugin(SkillFileSystem, {
        dshHome: resolve(root, '.tmp/tool-catalog/.dsh'),
        agentsHome: resolve(root, '.tmp/tool-catalog/.agents'),
      })
      await ctx.plugin(ToolSkill)
    },
  },
  {
    pkg: '@deepseek-ai/dsh-tool-session-query',
    dir: 'tool-session-query',
    source: 'packages/session-query/tool-session-query/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.sessionQuery', 'a calling Agent for workspace authority'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(SessionStore)
      await ctx.plugin(SqliteSessionQueryEngine, { path: ':memory:' })
      await ctx.plugin(ToolSessionQuery)
    },
    note:
      'The five read-only tools hide provider cursors and authorize every result from the immutable calling agent session. The package is opt-in; compositions that need enforced deadlines or bounded inline output also mount the generic timeout or spill policies.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-subagent',
    dir: 'tool-subagent',
    source: {
      list_subagent_models: 'packages/subagent/tool-subagent/src/list-models.ts',
      subagent: 'packages/subagent/tool-subagent/src/index.ts',
    },
    requires: ['ctx.tools', 'ctx.subagents', 'ctx.systemPrompt', 'ctx.llm for model discovery and selected-route validation'],
    writes: ['tool/call', 'tool/result', 'child session events through the chosen provider'],
    shippedNames: ['subagent', 'subagent_fork'],
    async mount(ctx) {
      await ctx.plugin(SubagentRuntime)
      await ctx.plugin(LlmRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.plugin(ToolSubagent, { provider: 'mock' })
      registerListSubagentModels(ctx, { routes: [{ provider: 'mock', model: 'mock' }] })
    },
    note:
      'The registered delegation name is the load-time `toolName` config (default `subagent`); the default schema above has model selection off, while the discovery schema is shown as the fixed companion available in an enabled Session. Web presets sample the Plugins preference for each new top-level Session and preserve that decision for its child Sessions; `subagent_fork` remains fixed-route. Each instance independently controls whether it reads model-selection settings and its background behavior through `modelSelectionSettings`, `backgroundMode`, and `enableRunInBackground`.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-subagent-control',
    dir: 'tool-subagent-control',
    source: {
      interrupt_agent: 'packages/subagent/tool-subagent-control/src/index.ts',
      list_agents: 'packages/subagent/tool-subagent-control/src/list-agents.ts',
      send_message: 'packages/subagent/tool-subagent-control/src/index.ts',
    },
    requires: ['ctx.tools', 'ctx.subagents', 'ctx.agents and ctx.sessionProjections (list_agents only)'],
    writes: ['tool/call', 'tool/result', 'child session events through ctx.subagents'],
    async mount(ctx) {
      await ctx.plugin(SubagentRuntime)
      await ctx.plugin(LocalJobRegistry)
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(SessionStore)
      await ctx.plugin(ToolSubagentControl)
      await ctx.plugin(ToolSubagentListAgents)
    },
    note:
      'The globally named control tools over continuable background subagents: provider-bound `tool-subagent` instances register distinct delegation tools, while this package registers `send_message` and `interrupt_agent` once, plus `list_agents` from its separately loaded `/list-agents` plugin (whose catalog rows use the sessionProjections and live Agent registries).',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-jobs',
    dir: 'tool-jobs',
    source: 'packages/jobs/tool-jobs/src/index.ts',
    requires: ['ctx.tools', 'ctx.jobs', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result', 'user/message via agent.inject() for background completion notices'],
    async mount(ctx) {
      await ctx.plugin(LocalJobRegistry)
      await ctx.plugin(ToolTasks)
    },
    note:
      'The kind-agnostic background-job controller: background bash commands, PTY sends, and subagents are read, listed, and killed through the same three tools. Loading the plugin attaches the controller that arms producers\' `ctx.jobs.start()`.',
  },
  {
    pkg: '@deepseek-ai/dsh-experimental-tool-agent-team',
    dir: 'tool-agent-team',
    source: 'packages/experimental/tool-agent-team/src/index.ts',
    requires: ['ctx.tools', 'ctx.systemPrompt', 'ctx.agentTeams', 'an exact live Team member Agent'],
    writes: ['tool/call', 'team/member', 'team/message/queued', 'team/message/delivered', 'team/task', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(SessionStore)
      const session = ctx.sessions.create(SessionId('tool-catalog-team-lead'))
      let agent!: Agent
      const membership = {
        get root() { return agent },
        id: session.id,
        role: 'lead' as const,
        name: 'lead',
      }
      ctx.provide('agentTeams', {
        tryMembership: (candidate: Agent) => candidate === agent ? membership : undefined,
        membership: () => membership,
      } as unknown as TeamService)
      await ctx.plugin(Object.assign((inner: Context) => {
        agent = {
          id: session.id,
          session,
          options: {},
          status: 'idle',
        } as unknown as Agent
        Object.assign(agent, { ctx: createScope(inner, agent).ctx })
        inner.agents.register(agent)
      }, { inject: ['tools', 'systemPrompt', 'agents', 'agentTeams'] }))
      await ctx.plugin(ToolTeam)
      catalogChildScopes.set(ctx, agent)
    },
    scope: ctx => catalogChildScopes.get(ctx) as Agent,
    note:
      'All nine tools are scoped to implicit Team Leads and durable teammates. The shipped dsh-base bundle keeps the package disabled; the documented Agent Teams profile patch enables it while disabling the legacy continuable-child control names.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-todo',
    dir: 'tool-todo',
    source: 'packages/todo/tool-todo/src/index.ts',
    requires: ['ctx.tools', 'owning Agent session'],
    writes: ['tool/call', 'todo/write', 'tool/result'],
    async mount(ctx) {
      await ctx.plugin(ToolTodo, { allowParallelInProgress: true })
    },
    note:
      'todo_write is session-owned state; UIs render the latest todo/write event as a checklist. `allowParallelInProgress` is required with no default, so the catalog states its choice: `true`, whose description invites several `in_progress` items. A deployment choosing `false` receives the same tool with a description asking for exactly one active task.',
  },
  {
    pkg: '@deepseek-ai/dsh-tool-workflow',
    dir: 'tool-workflow',
    source: 'packages/workflow/tool-workflow/src/index.ts',
    requires: ['ctx.tools', 'ctx.workflowEngine', 'ctx.systemPrompt', 'a calling Agent (exec.agent parents the script children)'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // The tool injects `workflows`; boot the vm engine over a scripted
      // subagent provider to satisfy it. The schema does not depend on which
      // provider backs the engine.
      await ctx.plugin(SubagentRuntime)
      registerCatalogSubagentProvider(ctx, 'mock')
      await ctx.plugin(VmWorkflowEngine, { provider: 'mock' })
      await ctx.plugin(ToolWorkflow)
    },
  },
  {
    pkg: '@deepseek-ai/dsh-tool-web',
    dir: 'tool-web',
    source: 'packages/web/tool-web/src/index.ts',
    requires: ['ctx.tools', 'ctx.web', 'ctx.systemPrompt'],
    writes: ['tool/call', 'tool/result'],
    async mount(ctx) {
      // Mount search and fetch providers so both tools register. Their schemas
      // do not depend on provider identity or availability.
      await ctx.plugin(WebRuntime)
      await ctx.plugin(WebSearchExa)
      await ctx.plugin(WebFetchLocal)
      await ctx.plugin(ToolWeb)
    },
    note:
      'web_search and web_fetch keep provider selection behind ctx.web so model-visible schemas stay stable across backend swaps.',
  },
]

/** One package's contribution to the catalog: its schemas plus attribution. */
interface CatalogPackage {
  pkg: string
  sources: Readonly<Record<string, string>>
  requires: string[]
  writes: string[]
  shippedNames?: string[]
  schemas: ToolSchema[]
  /** A deployment note (see {@link ToolPackage.note}), rendered after the tools. */
  note?: string
}

/** The whole catalog: one entry per booted tool package, in manifest order. */
export type ToolCatalog = CatalogPackage[]

/**
 * Assert the boot manifest covers every shipped tool package on disk (a
 * `tool-*` leaf under `packages/`).
 * Booting has no source declaration to enumerate, so this glob restores the
 * "a new tool cannot be silently undocumented" guarantee: an unlisted package
 * fails the generator (and the freshness gate) until it is added to
 * {@link TOOL_PACKAGES}. Exported for a direct negative test.
 *
 * `scanRoot` defaults to the repo root; a test may point it at a fixture tree.
 */
export function assertManifestComplete(packages: ToolPackage[] = TOOL_PACKAGES, scanRoot: string = root): void {
  const onDisk = globSync('packages/*/tool-*', { cwd: scanRoot }).map(p => basename(p)).sort()
  const listed = new Set(packages.map(p => p.dir))
  const missing = onDisk.filter(dir => !listed.has(dir))
  if (missing.length > 0) {
    throw new Error(
      `gen-tool-catalog: ${missing.length} tool package(s) not in the boot manifest: ${missing.join(', ')}. `
      + 'Add each to TOOL_PACKAGES in scripts/gen-tool-catalog.ts so its schema is catalogued.',
    )
  }
}

/**
 * Assert one manifest entry actually registered a tool.
 *
 * A tool package that boots without registering anything is a broken boot, not
 * an empty catalog section. The usual cause is an `inject` the entry's `mount`
 * does not satisfy: cordis leaves the plugin PENDING, every step here still
 * succeeds, and the generator writes a catalog missing that package's tools.
 * The freshness gate stays green because regeneration reproduces the omission.
 * {@link assertManifestComplete} cannot see this: the
 * package IS listed, it just contributed nothing.
 * @param entry - the manifest entry that was booted.
 * @param harvested - how many schemas its boot registered.
 * @throws when the boot registered no tool at all.
 */
export function assertToolsHarvested(entry: ToolPackage, harvested: number): void {
  if (harvested > 0) return
  throw new Error(
    `gen-tool-catalog: ${entry.pkg} booted without registering a single tool. `
    + 'Its plugin is most likely PENDING on a service this manifest entry does not mount — '
    + `compare the plugin's inject with mount() and requires: ${entry.requires.join(', ')}.`,
  )
}

/**
 * Boot each tool package on a fresh Context and harvest its model-facing
 * schemas. A fresh Context per package keeps attribution clean (each entry's
 * schemas come from exactly that package) and isolates a boot failure to its
 * own entry. Disposed after harvest so no executor/provider outlives the run.
 */
export async function collectToolCatalog(packages: ToolPackage[] = TOOL_PACKAGES): Promise<ToolCatalog> {
  assertManifestComplete(packages)
  const catalog: ToolCatalog = []
  for (const entry of packages) {
    const ctx = new Context()
    // Dispose in `finally` so a throw from `mount`/`schemas()` after earlier
    // plugins mounted still tears the context down (no leaked executor/provider
    // fiber) — the repo's "dispose must reach quiescence" rule.
    try {
      await ctx.plugin(SessionProjectionRegistry)
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime, entry.toolsConfig ?? {})
      await entry.mount(ctx)
      const schemas = ctx.tools.schemas(entry.scope?.(ctx)).sort((a, b) => a.name.localeCompare(b.name))
      assertToolsHarvested(entry, schemas.length)
      catalog.push({
        pkg: entry.pkg,
        sources: Object.fromEntries(schemas.map(schema => [
          schema.name,
          toolSource(entry, schema.name),
        ])),
        requires: entry.requires,
        writes: entry.writes,
        schemas,
        ...entry.shippedNames !== undefined ? { shippedNames: entry.shippedNames } : {},
        ...entry.note !== undefined ? { note: entry.note } : {},
      })
    } finally {
      await ctx.fiber.dispose()
    }
  }
  return catalog
}

/** Resolve one harvested tool to the plugin source that registered it. */
function toolSource(entry: ToolPackage, toolName: string): string {
  if (typeof entry.source === 'string') return entry.source
  const source = entry.source[toolName]
  if (source === undefined) {
    throw new Error(
      `gen-tool-catalog: ${entry.pkg} has no source mapping for harvested tool ${toolName}`,
    )
  }
  return source
}

/** Render one tool's entry: name, description, JSON-Schema parameters, source. */
function renderTool(schema: ToolSchema, source: string): string[] {
  const out = [`### \`${schema.name}\``, '']
  if (schema.description) out.push(schema.description, '')
  out.push('```json', JSON.stringify(schema.parameters, null, 2), '```', '')
  out.push(`Source: [\`${source}\`](../${source})`, '')
  return out
}

function codeList(values: string[] | undefined): string {
  return values?.length ? values.map(value => `\`${value}\``).join(', ') : '-'
}

function tableCell(value: string | undefined): string {
  return value ? value.replace(/\|/g, '\\|').replace(/\n/g, '<br>') : '-'
}

/** Render the full catalog (pure, deterministic given the manifest-ordered input). */
export function render(catalog: ToolCatalog): string {
  const lines: string[] = [
    '<!-- Generated by scripts/gen-tool-catalog.ts — do not edit by hand.',
    '     Run `pnpm run gen-tool-catalog` to regenerate. -->',
    '',
    '# Tool Schema Catalog',
    '',
    'Every model-facing tool a shipped plugin contributes to `ctx.tools`: the `name`, `description`, and JSON-Schema `parameters` the model receives via the system-prompt assembly. It complements the [subsystem pages](subsystems/core.md) (the types plus each page\'s generated Cordis API region) — this page is the *tools* the agent is offered.',
    '',
    'This file is GENERATED and verified fresh by `pnpm run verify-tool-catalog` (part of `doc-sync`) — do not edit it by hand. Unlike the cordis catalog (a pure source-AST pass), this generator BOOTS each tool plugin on a real context and reads `ctx.tools.schemas()`, because a tool schema is not statically knowable (runtime-spread enums, concatenated descriptions, config-driven names, raw-JSON-Schema MCP tools). A completeness guard globs `packages/*/tool-*` and fails if any package is missing from the generator\'s boot manifest, so a new tool cannot be silently undocumented.',
    '',
    'Scope: shipped product tools under `packages/*/tool-*`, each booted with its DEFAULT config, except where a Config field is REQUIRED with no default — there the generator must choose, and the per-package note records which branch this page shows. The registered tool NAME can be a load-time config (e.g. `tool-subagent`\'s `toolName`), so a deployment may expose a package under a different or additional name — a per-package note records those shipped aliases where they exist. The `examples/` demo tools (e.g. `echo`) are excluded, matching the cordis catalog\'s packages-only scope.',
    '',
    '## Tool Package Map',
    '',
    'This table connects model-visible tool names to the plugin package and service seams behind them. Exact JSON Schemas follow in the package sections below.',
    '',
    '| Tool package | Model-visible names | Requires | Writes / affects | Shipped aliases | Deployment note |',
    '| --- | --- | --- | --- | --- | --- |',
    ...catalog.map(entry => `| \`${entry.pkg}\` | ${codeList(entry.schemas.map(schema => schema.name))} | ${codeList(entry.requires)} | ${codeList(entry.writes)} | ${codeList(entry.shippedNames)} | ${tableCell(entry.note)} |`),
    '',
  ]
  for (const entry of catalog) {
    lines.push(`<a id="${githubSlug(entry.pkg)}"></a>`, '', `## \`${entry.pkg}\``, '')
    for (const schema of entry.schemas) {
      // Collection validated that every harvested schema has a source.
      const source = entry.sources[schema.name] as string
      lines.push(...renderTool(schema, source))
    }
    if (entry.note) lines.push(entry.note, '')
  }
  return lines.join('\n')
}

/** CLI entry: default writes the catalog, `--check` fails if the committed copy
 * is stale. Guarded behind an entry-point check so importing this module for
 * tests neither regenerates the committed file nor calls process.exit. */
async function main(): Promise<void> {
  const content = render(await collectToolCatalog())
  if (process.argv.includes('--check')) {
    let committed: string | null = null
    try {
      committed = readFileSync(resolve(root, OUT), 'utf8')
    } catch {
      // Only ENOENT (not yet generated) is expected; a present-but-unreadable
      // file is not a state this repo produces. Either way the remedy is the
      // same — regenerate — so treat a read failure as "stale".
      committed = null
    }
    if (committed === content) {
      console.log(`gen-tool-catalog: ${OUT} is up to date.`)
      process.exit(0)
    }
    console.error(`gen-tool-catalog: ${OUT} is stale. Run \`pnpm run gen-tool-catalog\` and commit ${OUT}.`)
    const committedLines = committed?.split('\n') ?? []
    const generatedLines = content.split('\n')
    const lineCount = Math.max(committedLines.length, generatedLines.length)
    for (let index = 0; index < lineCount; index += 1) {
      if (committedLines[index] === generatedLines[index]) continue
      console.error(`gen-tool-catalog: first difference at line ${index + 1}`)
      console.error(`  committed: ${JSON.stringify(committedLines[index])}`)
      console.error(`  generated: ${JSON.stringify(generatedLines[index])}`)
      break
    }
    process.exit(1)
  }

  writeFileSync(resolve(root, OUT), content)
  console.log(`gen-tool-catalog: wrote ${OUT}.`)
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  await main()
}
