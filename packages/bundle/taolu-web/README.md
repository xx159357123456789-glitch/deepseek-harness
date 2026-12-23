---
description: "Add the presales workbench, its sole research and scheme-answer preset, and the default model route to a Web profile."
kind: "package-bundle"
---

# @deepseek-ai/dsh-taolu-web

English | [中文](README.zh.md)

## Summary

Open one [presales workbench](../../client/ui-taolu-research/README.md) for customer scheme questions, data and literature feasibility research, and scheme preparation. The `taolu` profile supplies only `shouqian`, with research and reviewed-knowledge-base tools in the same Session; users do not choose an identity. Deployment data paths and service locations are explicit environment inputs. An unset or unreadable required input refuses Session creation instead of returning unsupported findings.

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

### Launch the product

The shipped `taolu` profile stacks this layer over the browser surface:

```sh
dsh --profile taolu
```

Adding the layer to an initialized `web` profile gets the same surface on a profile you already own:

```sh
dsh plugin --profile web add @deepseek-ai/dsh-taolu-web
```

Removing it with `dsh plugin --profile web remove @deepseek-ai/dsh-taolu-web` takes the whole layer back out: the preset compositions, the browser roster row, and the model overrides.

### Configure the workbook

Export `TAOLU_GBD_DATA_PATH` before launching the profile:

```sh
TAOLU_GBD_DATA_PATH=/srv/taolu/assets/GBD.xlsx dsh --profile taolu
```

The variable is read when the patch is resolved. An empty or unreadable value fails that row's activation, and the failure takes the whole profile composition with it: the tool rejects a blank `dataPath` at load instead of selecting a fallback workbook.

### Configure the model credential

The default route resolves its key per request through `ZHIPU_API_KEY`, from the inherited environment or the deployment's credential document:

```sh
ZHIPU_API_KEY=... dsh --profile taolu
```

A missing key does not stop the surface from starting; requests fail until it is supplied. The Models page in General settings can also point the route at another provider, and a `llm-pi-ai:` section in the user-settings document overrides this layer live.

### What you get

New Sessions use the sole `shouqian` preset, including GBD, literature, scheme answers, and the research-module tools. The deployment excludes coding and user-authored preset roots and disables the identity picker and its settings section. General, OpenScience, and Skills settings remain available. The [tool packages](../../taolu/README.md) own execution and evidence limits; the [workbench](../../client/ui-taolu-research/README.md) owns presentation.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package's runtime content is [`cordis.patch.yml`](cordis.patch.yml). Applied after `dsh-web-app`, it holds three parts.

Two id-targeted overrides restate rows `dsh-base` inserted, each restating every key a patch replaces:

| Row | What it sets |
|---|---|
| `llm-pi-ai` | The `zai-coding-cn` provider route: display name, `ZHIPU_API_KEY`, endpoint, and the single model `glm-5.3-flash` |
| `agent-default-model` | `provider: zai-coding-cn`, `model: glm-5.3-flash` |

One `insert` adds one row:

| Row | Plugin |
|---|---|
| `ui-taolu-research` | `@deepseek-ai/dsh-client-ui-taolu-research` — the browser roster row |

[`presets/shouqian/agent.cordis.yml`](presets/shouqian/agent.cordis.yml) owns the Session-scoped tools. `TAOLU_PRESET_ROOT` must point to the shipped [`presets/`](presets/) directory, which contains only that identity. `includeShippedRoot: false` and `includeUserRoot: false` exclude alternate roots; `ui-agent-preset` is disabled. The [single-identity decision](../../../.agents/notes/implemented/simplification/2026-11-02-presales-only-identity.md) records capability consolidation and durable-data constraints.

This static bundle holds no mutable state and installs no runtime invariant.

| File | Role |
|---|---|
| [`cordis.patch.yml`](cordis.patch.yml) | Ordered Web patch: two model overrides and the roster-row insert |
| [`src/index.ts`](src/index.ts) | Empty module entry; the patch is the runtime content |
| — | No runtime invariant companion is published; the mounted tool and Client plugins own their activation requirements and invariants. |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [GBD Host tool](../../taolu/tool-gbd/README.md) — the tool, its configuration bounds, and the projection the page renders.
- [Taolu research workbench](../../client/ui-taolu-research/README.md) — the browser navigation, the GBD workspace, the product brand, and the palette.
- [Web bundle](../web-app/README.md) — the stable browser layer this patch extends.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the taolu tool rows the shipped presets mount and the model route this layer selects.

#### KV Cache effect

This bundle adds no model request content of its own; the inserted tool row owns the prompt, schema, and cache effect, and the model override changes which provider serves the request rather than what the request contains.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Ordered composition** — `dsh-base`, `dsh-web-app`, and this package must remain in that order: the layer repaints rows the two below it inserted.
- **One model by default** — the route ships `glm-5.3-flash` alone. Another model is a user-settings change, not a second shipped default.
- **Three paged modules** — the workbench presents GBD, scheme answers, and bibliometrics as pages; the six other research modules are connected session capabilities without dedicated pages yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
