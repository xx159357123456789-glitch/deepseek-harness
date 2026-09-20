import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { bindScopeParent, createScope, scopeOf } from '@deepseek-ai/dsh-scope'
import SkillRegistry, {
  type SkillCandidate,
  type SkillDefinition,
  type SkillLookupOptions,
  type SkillProvider,
  type SkillViewOptions,
} from '@deepseek-ai/dsh-skill'

/** Kebab-case names of one catalog listing, in registry order. */
function names(skills: readonly { readonly name: string }[]): string[] {
  return skills.map(skill => skill.name)
}

function memorySkill(name: string, rank = 100): SkillCandidate {
  return {
    name,
    description: `${name} description`,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'memory',
    source: 'memory',
    rank,
    locator: { content: `${name} body.` },
  }
}

/** Provider that records every lookup it receives, so callers can prove what it was handed. */
class RecordingProvider implements SkillProvider {
  readonly name = 'memory'
  listCalls = 0
  readonly loaded: string[] = []
  readonly lookups: SkillLookupOptions[] = []

  constructor(private readonly candidates: SkillCandidate[]) {}

  async list(options: SkillLookupOptions): Promise<SkillCandidate[]> {
    this.listCalls += 1
    this.lookups.push(options)
    return this.candidates
  }

  async get(candidate: SkillCandidate, options: SkillLookupOptions): Promise<SkillDefinition | undefined> {
    this.loaded.push(candidate.name)
    this.lookups.push(options)
    return { ...candidate, content: (candidate.locator as { content: string }).content }
  }
}

/** A registry holding two skills from one provider. */
async function registry(): Promise<{ ctx: Context; provider: RecordingProvider }> {
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  const provider = new RecordingProvider([
    memorySkill('alpha-skill', 10),
    memorySkill('beta-skill', 20),
  ])
  ctx.skills.registerProvider(() => provider)
  return { ctx, provider }
}

/** The skills service as a scoped caller resolves it (scope contexts declare no inject). */
function scopedSkills(ctx: Context): SkillRegistry {
  const skills = ctx.get('skills')
  if (skills === undefined) throw new Error('skills service missing')
  return skills
}

/**
 * Distinct caller identities. A visibility contribution is written against the
 * caller it sees, so these stand in for live agents without inventing agent
 * behavior this package never reads.
 */
const callerA = { id: 'agent-a' } as unknown as Agent
const callerB = { id: 'agent-b' } as unknown as Agent

describe('SkillRegistry visibility', () => {
  it('applies every contribution with AND to list, snapshot, and get', async () => {
    const { ctx, provider } = await registry()
    ctx.skills.registerVisibility(() => ({
      name: 'hide-beta',
      visible: skill => skill.name !== 'beta-skill',
    }))
    ctx.skills.registerVisibility(() => ({ name: 'allow-everything', visible: () => true }))

    expect(names(await ctx.skills.list())).toEqual(['alpha-skill'])
    expect(names((await ctx.skills.snapshot()).skills)).toEqual(['alpha-skill'])
    expect((await ctx.skills.snapshot()).complete).toBe(true)

    // A filtered skill is reported exactly like an unknown name, and its
    // provider is never asked to load it.
    expect(await ctx.skills.get('beta-skill')).toBeUndefined()
    expect(provider.loaded).toEqual([])
    expect((await ctx.skills.get('alpha-skill'))?.content).toBe('alpha-skill body.')
    expect(provider.loaded).toEqual(['alpha-skill'])
  })

  it('lets a caller with no agent be decided by the contribution itself', async () => {
    const { ctx } = await registry()
    ctx.skills.registerVisibility(() => ({
      name: 'requires-agent',
      visible: (_skill, view) => view.agent !== undefined,
    }))

    expect(names(await ctx.skills.list({ agent: callerA }))).toEqual(['alpha-skill', 'beta-skill'])
    expect(await ctx.skills.list()).toEqual([])
    expect(await ctx.skills.get('alpha-skill', { agent: callerA })).toBeDefined()
    expect(await ctx.skills.get('alpha-skill')).toBeUndefined()

    // The opposite default is equally available to a contribution.
    const { ctx: admitting } = await registry()
    admitting.skills.registerVisibility(() => ({
      name: 'admits-cold-callers',
      visible: (_skill, view) => view.agent === undefined,
    }))
    expect(await admitting.skills.list({ agent: callerA })).toEqual([])
    expect(names(await admitting.skills.list())).toEqual(['alpha-skill', 'beta-skill'])
  })

  it('evaluates visibility per call rather than through the collect cache', async () => {
    const { ctx, provider } = await registry()
    const change = vi.fn()
    ctx.on('skills/change', change)
    // Same caller scope and cwd for both reads; only the caller agent differs.
    ctx.skills.registerVisibility(() => ({
      name: 'hide-beta-from-a',
      visible: (skill, view) => view.agent !== callerA || skill.name !== 'beta-skill',
    }))

    expect(names(await ctx.skills.list({ agent: callerA }))).toEqual(['alpha-skill'])
    expect(names(await ctx.skills.list({ agent: callerB }))).toEqual(['alpha-skill', 'beta-skill'])
    // One discovery served both differing views: the collect cache key and the
    // cached entries carry no visibility, and registering a contribution
    // neither invalidated the catalog nor notified observers.
    expect(provider.listCalls).toBe(1)
    expect(change).not.toHaveBeenCalled()
  })

  it('scopes each contribution to its layer and ANDs the whole chain', async () => {
    const { ctx } = await registry()
    ctx.skills.register({
      name: 'gamma-skill',
      description: 'Gamma description',
      source: 'runtime',
      content: 'gamma-skill body.',
    })
    ctx.skills.registerVisibility(() => ({
      name: 'global-hides-alpha',
      visible: skill => skill.name !== 'alpha-skill',
    }))
    const preset = createScope(ctx, { preset: 'filters-beta' })
    const presetScope = scopeOf(preset.ctx)
    scopedSkills(preset.ctx).registerVisibility(() => ({
      name: 'preset-hides-beta',
      visible: skill => skill.name !== 'beta-skill',
    }))
    const unrelated = createScope(ctx, { preset: 'no-filters' })

    expect(names(await ctx.skills.list())).toEqual(['beta-skill', 'gamma-skill'])
    // The nearer layer adds a filter; it does not replace the farther one.
    expect(names(await ctx.skills.list({ scope: presetScope }))).toEqual(['gamma-skill'])
    expect(names(await ctx.skills.list({ scope: scopeOf(unrelated.ctx) }))).toEqual(['beta-skill', 'gamma-skill'])
    expect((await ctx.skills.get('beta-skill', { scope: presetScope }))).toBeUndefined()
    expect((await ctx.skills.get('beta-skill'))?.content).toBe('beta-skill body.')

    // An agent key inherits the filters of the preset layer it is chained to.
    const agentKey = {}
    bindScopeParent(agentKey, presetScope as object)
    expect(names(await ctx.skills.list({ scope: agentKey }))).toEqual(['gamma-skill'])

    await preset.dispose()
    await unrelated.dispose()
  })

  it('reports duplicate contribution names per layer and accepts them across layers', async () => {
    const { ctx } = await registry()
    ctx.skills.registerVisibility(() => ({ name: 'shared-name', visible: () => true }))
    expect(() => ctx.skills.registerVisibility(() => ({ name: 'shared-name', visible: () => true })))
      .toThrow('a skill visibility contribution named "shared-name" is already registered')

    const preset = createScope(ctx, { preset: 'duplicates' })
    expect(() => scopedSkills(preset.ctx).registerVisibility(() => ({ name: 'shared-name', visible: () => true })))
      .not.toThrow()
    expect(() => scopedSkills(preset.ctx).registerVisibility(() => ({ name: 'shared-name', visible: () => true })))
      .toThrow('a skill visibility contribution named "shared-name" is already registered in this scope')

    await preset.dispose()
  })

  it('aborts the registration lifecycle and drops the filter on disposal', async () => {
    const { ctx } = await registry()
    let lifecycle: AbortSignal | undefined
    const dispose = ctx.skills.registerVisibility((control) => {
      lifecycle = control.signal
      return { name: 'hide-beta', visible: skill => skill.name !== 'beta-skill' }
    })

    expect(lifecycle?.aborted).toBe(false)
    expect(names(await ctx.skills.list())).toEqual(['alpha-skill'])
    dispose()
    expect(lifecycle?.aborted).toBe(true)
    expect(names(await ctx.skills.list())).toEqual(['alpha-skill', 'beta-skill'])
  })

  it('drops a plugin-mounted filter when its fiber is disposed', async () => {
    const { ctx } = await registry()
    const fiber = await ctx.plugin({
      name: 'session-visibility',
      inject: ['skills'],
      apply(pluginCtx: Context) {
        pluginCtx.skills.registerVisibility(() => ({
          name: 'hide-beta',
          visible: skill => skill.name !== 'beta-skill',
        }))
      },
    })

    expect(names(await ctx.skills.list())).toEqual(['alpha-skill'])
    await fiber.dispose()
    expect(names(await ctx.skills.list())).toEqual(['alpha-skill', 'beta-skill'])
  })

  it('propagates a failing factory without registering a contribution', async () => {
    const { ctx } = await registry()
    expect(() => ctx.skills.registerVisibility(() => {
      throw new Error('bad module mapping')
    })).toThrow('bad module mapping')
    expect(names(await ctx.skills.list())).toEqual(['alpha-skill', 'beta-skill'])
  })

  it('keeps the provider contract unchanged while the caller supplies a view', async () => {
    const { ctx, provider } = await registry()
    const signal = new AbortController().signal
    const preset = createScope(ctx, { preset: 'provider-contract' })
    const view: SkillViewOptions = {
      cwd: '/workspace',
      signal,
      scope: scopeOf(preset.ctx),
      agent: callerA,
    }

    expect(names(await ctx.skills.list(view))).toEqual(['alpha-skill', 'beta-skill'])
    // Providers borrow the caller's lookup object and read cwd and signal from
    // it; `scope` and `agent` are registry inputs, not provider inputs.
    expect(provider.lookups[0]?.cwd).toBe('/workspace')
    expect(provider.lookups[0]?.signal).toBe(signal)
    expect((await ctx.skills.get('alpha-skill', view))?.content).toBe('alpha-skill body.')
    expect(provider.lookups[1]?.cwd).toBe('/workspace')
    expect(provider.lookups[1]?.signal).toBe(signal)

    // Compile-time guard: `agent` must never join the provider lookup contract.
    const providerContractHasNoAgent: 'agent' extends keyof SkillLookupOptions ? never : true = true
    expect(providerContractHasNoAgent).toBe(true)

    await preset.dispose()
  })
})
