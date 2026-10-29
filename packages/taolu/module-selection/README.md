---
description: "Session-scoped research module selection for the taolu workbench: the taolu/modules event, the taoluModules projection, the /modules command, the taolu:modules prompt section, and the skill visibility contribution it drives."
kind: "package-reference"
---

# @deepseek-ai/dsh-taolu-module-selection

English | [中文](README.zh.md)

## Summary

This package decides which of the taolu workbench's twelve research modules a session covers. The user checks modules in the palette, `/modules <all|id,id,…>` replaces the whole selection, and one log-only `taolu/modules` event records it, so resume and fork restore the same scope. Three surfaces read that one selection and none of them re-derives it: the `taolu:modules` prompt section states the scope in force, the skill visibility contribution refuses a skill whose module is not selected, and the `taoluModules` projection serves the browser. A session that has selected every module renders no section and filters no skill.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin in every agent composition whose sessions should be scoped this way. It registers into host registries and publishes no service of its own, so it needs no isolate realm, and it takes no configuration: the twelve modules, their knowledge sources, their skills, and their tools are product facts rather than deployment choices.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-skill'
- name: '@deepseek-ai/dsh-taolu-module-selection'
```

`systemPrompt`, `sessionProjections`, and `skills` are required injections, so a composition missing one leaves this plugin pending rather than half-applied. A `commands` registry is optional: without one the other four contributions still work and `/modules` simply does not exist.

### The `/modules` command

| Input | Effect |
|---|---|
| `all` | Select every module. This is also the state of a session whose log carries no selection |
| `gbd,mr` | Replace the whole selection with exactly these modules |
| anything else | Refuse with the valid ids named; the selection does not change |

The selection is a set, not a list: order and repetition in the argument are irrelevant, and the recorded value is always in navigator order. A selection submitted while a turn is open stays pending until the next accepted in-turn pre-step commits it, so one step's request and its tool calls never run under a scope that changed halfway through; between turns the change is committed immediately. The command result reports which of the four outcomes happened — committed, queued, cancelled (a pending opposite was cleared and the logged set already matches), or no-op.

### The skill visibility contribution

Every skill the mapping in [`src/modules.ts`](src/modules.ts) names is gated: a caller with that skill's module unselected cannot see it in the session catalog and cannot load it through the `skill` tool. A skill in no module is never gated, and a caller without an agent — the cold-session catalog read a session listing performs — sees the full catalog, because a dormant session has no selection to apply. The contribution is evaluated on every registry read rather than cached, so a selection change takes effect on the next read without invalidating any catalog.

### The `taoluModules` projection

The wire value is `{ modules: string[]; pending: boolean }`: the selection in force, and whether a submitted selection has not reached the log yet. A reader that finds the key absent reads capability absence (the plugin is not composed), never "nothing is selected". The fold is latest-wins over the `taolu/modules` events, and pair-matches the `/modules` `command/run` with its `command/done` by command id; a log with no selection folds to all twelve modules.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the four read surfaces stay consistent; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

One selection decides everything. The prompt section, the skill filter, and the projection all read the same value — the pending selection when one exists, the logged selection otherwise — so the prose a model reads and the catalog it can load from cannot disagree while a change is still awaiting its append.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: the `taolu/modules` event vocabulary, and the section, command, projection, and visibility registrations |
| [`src/modules.ts`](src/modules.ts) | The twelve modules, their knowledge sources, skills, tools, and the `/modules` grammar and section rendering |
| [`src/projection.ts`](src/projection.ts) | The `taoluModules` fold and its wire value |

### Decisions

- **Log-only, non-surface.** `taolu/modules` carries the whole selection rather than a delta, because that rule gives every projection fold a trivially cheap transition and makes every served value self-describing. Adding a `SessionEventMap` member is a vocabulary addition, so `SESSION_FORMAT_VERSION` does not move; the event deliberately carries no `ignorable` marker, because a build that does not know it would otherwise reconstruct a session under the wrong scope. Such a build refuses the log, and that recorded consequence is the intended failure.
- **Prompt section placement.** The section takes the `TEAM_POLICY` position: after the persona and before every per-tool section, so the scope is read before the tool guidance it restricts. Equal orders sort by section name, so sharing a position cannot reorder anything unpredictably.
- **The tool catalog is not trimmed.** Removing a tool would churn the request prefix on every selection change, and the visibility seam already carries the load-bearing half of the restriction. A schema that stays in the catalog is not an invitation: the section forbids calls to it.
- **`phenotype-recommendation` is gated by the standalone `phenotype` module.** The scheme-answer pipeline loads the skill, so a session that checks `qa` but not `phenotype` does not see it — that narrowing is the module scope doing its job, and the default all-selected scope keeps both. The skill tree's `phenotype` branch is a gating axis, not only a presentation axis.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Skill registry](../../skill/skill/README.md) — the visibility seam this package contributes to.
- [Session projection registry package](../../session/session-projection/) — the registry the `taoluModules` unit registers against.
- [Plan mode](../../plan/plan-mode/README.md) — the logged-selection and pending-until-pre-step shape this package follows.
- [Tool skill package](../../skill/tool-skill/) — the catalog and loader the visibility contribution narrows.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Prompt section

#### What the model sees

The model sees the `taolu:modules` section only while the selection is narrower than all twelve modules. The section names each checked module with its Chinese display name, its id, its knowledge source, its skills, and its tools, and closes with the restriction: data and conclusions of an unlisted module are not grounds for an answer, its skills must not be loaded, and its tools must not be called. The full-selection case contributes the empty string, so a session that never narrows its scope sends a prompt that is byte-identical to one written before this package existed.

#### Token effect

The section costs one line per checked module, and nothing at all while every module is checked. Narrowing the selection also shortens the session skill catalog by the gated skills' entries.

#### KV Cache effect

Prefix-stable in the common case, and deliberately so: the tool schemas never change with the selection, and a session that leaves every module checked renders no section at all. A narrowing selection changes the section text and republishes the skill catalog, which is the same prompt transition any other state-carrying section produces.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **A prompt section and a catalog filter, not an execution gate.** A model that calls an unlistable tool is not refused by this package: the section forbids it, the skill loader refuses the gated skills, and the sandbox and approval axes stay independent. Execution-level isolation was explicitly out of scope for this increment.
- **Tool catalog membership is not scope.** A session whose selected modules are not composed still lists those modules' tool names in the section; the names are product vocabulary, and no check runs against the composed registry.
- **The client's projection value type has no outlet here.** The workbench reads `taoluModules` through its own projection table; this package's fence allowed no types-only module, so the client either declares that table entry locally or takes a later `./types` export.
- **No keyless recorded-session snapshot yet.** The deployment-specific entry compositions are the test-only composition's stand-in: the package's own REAL Loader composition spec drives the command, the section, the catalog, and the loader end to end.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Two of this package's specs read other sources of record as text rather than importing them: the Client registry for the twelve module ids, their navigator order, and their Chinese display names, and each tool package's `src/constants.ts` for the tool names. That is deliberate — the mapping must not acquire a dependency on fifteen packages a deployment may not install — and it fails on exactly the drift a value import would hide.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — one selection deciding the section, the filter, and the projection together; a pending selection reaching the log before the assembly it governs; a fold that is latest-wins over whole-value events — are asserted by this package's tests, and the event pairing the projection relies on (`command/run` and `command/done` correlated by command id) is owned and runtime-checked by `@deepseek-ai/dsh-commands`, not here.
