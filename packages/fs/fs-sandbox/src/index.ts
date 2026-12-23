/**
 * `SandboxedFileSystem`: the sandbox-enforcing implementation of the
 * `@deepseek-ai/dsh-fs` Service Definition. It extends `LocalFileSystem` so all
 * text-storage mechanics — resolve, stat, read/stream, list, the atomic
 * write and the read-match-write edit critical section — are the local
 * implementation's, verbatim; this package adds only the per-call POLICY fence
 * on the two mutations. Reads pass through untouched: every mode permits
 * reading.
 *
 * The fence is a policy check in TRUSTED code over a MODEL-CONTROLLED path,
 * NOT a kernel boundary — the operations are the seam's own (open, rename),
 * and only the target path is untrusted, so canonicalize-then-contain is the
 * complete answer to this surface. This is containment, not a security
 * boundary; kernel-grade isolation of untrusted CODE stays `ctx.shell`'s job
 * (`@deepseek-ai/dsh-bash-sandbox`). The residual
 * TOCTOU (an ancestor symlink swapped between the containment re-check and the
 * syscall) is narrowed by re-canonicalizing immediately before delegating and
 * is accepted for this threat model.
 *
 * Per-call policy: `read-only` denies every mutation; `workspace-write` allows
 * a mutation only when the target canonicalizes under the policy's workspace
 * root or a platform temp area from the shared `writableRoots` policy;
 * `danger-full-access` delegates unfenced. A denial throws the structured
 * `FS_SANDBOX_DENIED`.
 *
 * @module @deepseek-ai/dsh-fs-sandbox
 */

import { Context } from '@deepseek-ai/cordis'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import type { Config as LocalConfig } from '@deepseek-ai/dsh-fs-local'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsEditOutcome, FsEditRequest, FsInfo, FsTarget, FsVersion, FsWriteIntent, FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import { writableRoots } from '@deepseek-ai/dsh-sandbox'
import type { SandboxExecutionPolicy, SandboxMode } from '@deepseek-ai/dsh-sandbox'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { isPathUnder } from './containment.ts'
import { browserListDir, browserReadText, browserRelativePath, browserStat, browserTarget, browserWriteText, isBrowserWorkspaceCwd } from './browser.ts'
import type { BrowserFilesChannel } from './channel.ts'

/**
 * Plugin config: the local backend's knobs verbatim (`cwd` resolution default
 * and `diffBasisMaxBytes` overwrite-presentation bound). The sandbox default
 * (mode + `workspace-write` fallback root) is NOT here — `ctx.sandboxPolicy`
 * resolves each calling session for every enforcing capability.
 */
export type Config = LocalConfig

/**
 * Sandbox-enforcing filesystem backend. Registers as `ctx.fs` (loading it
 * INSTEAD OF `dsh-fs-local`, together with a `ctx.sandboxPolicy`, is the whole
 * swap — the model-facing tools are untouched). Its configured default mode is
 * the capability fact exposed by {@link sandboxMode}; `dsh-tool-fs` resolves
 * each session's mode and cwd into a policy for every mutation, while an
 * approved escalation may stamp a strictly wider mode for one call.
 */
export class SandboxedFileSystem extends LocalFileSystem {
  static inject = ['sandboxPolicy']

  private readonly defaultMode: SandboxMode
  constructor(ctx: Context, config: Config) {
    super(ctx, config)
    this.defaultMode = ctx.sandboxPolicy.defaultMode
  }

  /** The deployment default mode — the capability fact the tool layer reads to advertise escalation. */
  override get sandboxMode(): SandboxMode {
    return this.defaultMode
  }

  /**
   * Per-resolve call identity: each resolved browser target carries its own
   * channel face and calling actor, so concurrent sessions over the same
   * workspace never overwrite each other's authority. Keyed by the target
   * object identity, not by workspace URI.
   */
  private readonly browserRoutes = new WeakMap<FsTarget, { route: BrowserFilesChannel; actor: unknown; label: string }>()

  /**
   * Resolve with session routing: a browser-workspace session cwd routes the
   * target into the browser authorization channel (never the host filesystem);
   * every other call resolves on the host like the local backend.
   * @param path - the path to resolve; relative paths resolve against `opts.cwd`.
   * @param opts - cwd override, cancellation, and the calling `actor`.
   * @returns the stable target.
   */
  override async resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal; actor?: unknown }): Promise<FsTarget> {
    const cwd = opts?.cwd
    if (cwd === undefined || !isBrowserWorkspaceCwd(cwd)) {
      return super.resolve(path, opts)
    }
    const route = this.ctx.get('browserFiles') as BrowserFilesChannel | undefined
    if (opts?.signal?.aborted) throw new FsError('resolve aborted', 'FS_ABORTED')
    if (route === undefined || opts?.actor === undefined) {
      throw new FsError('browser workspace access is unavailable in this composition', 'FS_PERMISSION_DENIED')
    }
    const registry = this.ctx.get('workspaceRegistry') as
      | { list(): readonly { path: string; origin: 'host' | 'browser'; title: string }[] }
      | undefined
    const workspace = registry?.list().find(candidate => candidate.path === cwd && candidate.origin === 'browser')
    if (workspace === undefined) {
      throw new FsError(`no browser workspace registered at "${cwd}"`, 'FS_PERMISSION_DENIED')
    }
    const target = browserTarget(cwd, path).target
    this.browserRoutes.set(target, { route, actor: opts.actor, label: workspace.title })
    return target
  }

  /** The resolve-time route identity of one browser target, or undefined for host/foreign targets. */
  private routeFor(target: FsTarget): { route: BrowserFilesChannel; actor: unknown; label: string; relativePath: string } | undefined {
    const routed = this.browserRoutes.get(target)
    if (routed === undefined) return undefined
    return { ...routed, relativePath: browserRelativePath(target) }
  }

  /**
   * Stat a browser-workspace target through its channel (listing the parent);
   * host targets delegate to the local backend.
   * @param target - the resolved target to stat.
   * @param signal - aborts the metadata round-trip.
   * @returns metadata only, never content; undefined for an absent target.
   */
  override async stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    const routed = this.routeFor(target)
    if (routed === undefined) return super.stat(target, signal)
    return browserStat(target, routed.relativePath, routed.route, routed.actor, signal ?? new AbortController().signal)
  }

  /**
   * Read a browser-workspace text file through bounded channel windows; host
   * targets delegate to the local backend.
   * @param target - the resolved target to read.
   * @param signal - aborts the read.
   * @returns the full decoded UTF-8 content.
   */
  override async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    const routed = this.routeFor(target)
    if (routed === undefined) return super.readText(target, signal)
    return browserReadText(target, routed.relativePath, routed.route, routed.actor, signal ?? new AbortController().signal)
  }

  /**
   * List a browser-workspace directory through its channel; host targets
   * delegate to the local backend.
   * @param target - the resolved directory target.
   * @param signal - aborts the listing.
   * @returns one entry per direct child, in stable name order.
   */
  override async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    const routed = this.routeFor(target)
    if (routed === undefined) return super.listDir(target, signal)
    return browserListDir(target, routed.relativePath, routed.route, routed.actor, signal ?? new AbortController().signal)
  }

  /**
   * Write into a browser workspace through its channel (create-only, each
   * write individually confirmed by the authorizing browser); host targets
   * keep the sandbox policy fence below.
   * @param target - the resolved target to write.
   * @param content - the full new file content.
   * @param expected - the write intent guarding the write; omit for unconditional.
   * @param signal - aborts before atomic publication takes effect.
   * @param sandboxPolicy - ignored for browser targets (browser confirmation IS the policy).
   * @returns the write outcome, including the version the write produced.
   */
  override async writeText(
    target: FsTarget,
    content: string,
    expected?: FsWriteIntent,
    signal?: AbortSignal,
    sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsWriteOutcome> {
    const routed = this.routeFor(target)
    if (routed === undefined) return super.writeText(await this.checkedTarget(target, sandboxPolicy), content, expected, signal)
    if (expected !== undefined && expected.kind !== 'createIfAbsent') {
      throw new FsError(`cannot write "${target.displayPath}": browser workspace writes create new files only`, 'FS_NOT_OBSERVED')
    }
    return browserWriteText(target, routed.relativePath, content, routed.route, routed.actor, signal ?? new AbortController().signal)
  }

  /**
   * Streaming reads have no browser backend: every supported path must stay
   * inside the authorized browser workspace, so an oversized or unknown-size
   * browser target fails closed instead of reaching the host filesystem.
   * @param target - the resolved target to stream.
   * @returns never; browser targets always throw, host targets delegate.
   */
  override async streamText(target: FsTarget): Promise<AsyncIterable<string>> {
    const routed = this.routeFor(target)
    if (routed === undefined) return super.streamText(target)
    throw new FsError(`cannot stream "${target.displayPath}": browser workspace reads have no streaming backend`, 'FS_PERMISSION_DENIED')
  }

  /**
   * Fence the edit by the per-call policy, then delegate to the inherited
   * atomic edit. See {@link checkedTarget}.
   * @param target - the resolved target to edit.
   * @param edit - the literal search/replace request.
   * @param expected - the version guard; omit for an unconditional edit.
   * @param signal - aborts before atomic publication takes effect.
   * @param sandboxPolicy - the per-call mode and workspace root; omit to use
   *   the deployment fallback.
   * @returns the edit outcome from the inherited backend.
   */
  override async editText(
    target: FsTarget,
    edit: FsEditRequest,
    expected?: { version: FsVersion },
    signal?: AbortSignal,
    sandboxPolicy?: SandboxExecutionPolicy,
  ): Promise<FsEditOutcome> {
    return super.editText(await this.checkedTarget(target, sandboxPolicy), edit, expected, signal)
  }

  /**
   * Enforce the per-call policy against `target` and return the EXACT target the
   * mutation must use, so the checked identity is the mutated one (no
   * check-here-write-there TOCTOU). `read-only` denies; `workspace-write`
   * re-canonicalizes NOW (`resolve` realpaths the deepest existing ancestor,
   * reflecting a concurrently swapped symlink), requires containment under a
   * writable root, and returns THAT fresh target; `danger-full-access` returns
   * the caller's target unfenced. Throws the structured `FS_SANDBOX_DENIED` on
   * refusal — the tool layer maps it to the model-facing `[sandbox: …]` marker
   * and the escalation hint.
   */
  private async checkedTarget(target: FsTarget, sandboxPolicy?: SandboxExecutionPolicy): Promise<FsTarget> {
    const policy = sandboxPolicy ?? this.ctx.sandboxPolicy.resolve()
    const { mode } = policy
    if (mode === 'danger-full-access') return target
    if (mode === 'read-only') {
      throw new FsError(`cannot write "${target.displayPath}": file access denied under read-only mode`, 'FS_SANDBOX_DENIED')
    }
    // workspace-write: containment on the FRESH canonical path (catches a
    // symlink ancestor swapped since the tool resolved this target), and the
    // mutation delegates with THIS fresh target — never the stale one.
    const fresh = await this.resolve(target.displayPath)
    let contained = false
    for (const root of writableRoots(policy)) {
      if (await isPathUnder(fresh.targetKey, root)) {
        contained = true
        break
      }
    }
    if (!contained) {
      throw new FsError(`cannot write "${target.displayPath}": file access denied under workspace-write mode`, 'FS_SANDBOX_DENIED')
    }
    return fresh
  }
}

export default SandboxedFileSystem
