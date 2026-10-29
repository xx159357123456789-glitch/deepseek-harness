---
description: "Recommends up to three taolu route cards from a manifest-verified catalog snapshot for one customer request, or answers with the honest guidance state naming what is missing, for deployments composing or configuring the taolu_topic_recommendation tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-topic-recommendation

English | [中文](README.zh.md)

## Summary

This package answers one bounded pre-sale question: which catalog routes fit one customer request. The model calls `taolu_topic_recommendation` with the disease and any known budget, direction hint, or MVP parameters; the result carries up to three route cards with the catalog's own price, delivery cycle, recommendation reason, talking point, and benchmark PMIDs, or one of six honest guidance states naming what to confirm first. It never invents routes, never rewrites catalog copy, and never promises publication or data fit.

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

Mount the plugin where a session should recommend taolu routes from the deployment's catalog snapshot. The snapshot path is required configuration, so a deployment states its own data source rather than inheriting a hidden one, and the file must exist and match its manifest at activation.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-topic-recommendation'
  config:
    catalogSnapshotPath: C:/deploy/topic/catalog-snapshot.json
```

The snapshot's sibling `<name>.manifest.json` must sit beside it; the manifest's SHA-256 pins the exact bytes the tool serves.

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `catalogSnapshotPath` | yes | Filesystem path of the exported catalog snapshot in `dsh-taolu/catalog-snapshot@1` format. No default exists; a blank, missing, or tampered file fails at activation |

### Outcomes

| Mode | Meaning |
|---|---|
| `routine_recommendation` | Up to three ranked route cards, each carrying the catalog's own price, delivery cycle, recommendation reason, customer talking point, and benchmark PMIDs verbatim |
| `needs_budget_confirmation` | No budget was given, or no reviewed package covers the budget; the guidance asks for the budget instead of guessing |
| `needs_manual_consultation` | The budget is 10 万元 or more; the guidance routes to a human expert and no standardized package is offered |
| `needs_disease_confirmation` | Neither the disease nor the department produced candidates; the guidance asks for a standard disease name |
| `needs_disease_library` | The disease candidates have no approved route evidence; candidate or suspended evidence is never recommended |
| `needs_catalog_completion` | A viable direction exists but the matching on-sale routes lack formal knowledge cards; the guidance asks to complete them first |

### Failures and recovery

Every failure carries a stable code: `INVALID_CATALOG_SNAPSHOT` (the configured path is blank, unreadable, or fails manifest verification — checked at activation, so the composition refuses to load), or `INVALID_INPUT` (the request fails the bounded schema: an over-long field, an off-vocabulary enum, or an unknown key). Mistyped argument types fail earlier at the registry's own parameter validation with `INVALID_ARGS`. Caller cancellation settles with the registry's abort identity; a retry is a new call.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool validates, recommends, and renders; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package is the wiring slice of the research-workbench topic-recommendation module: it owns no recommendation logic itself. The `@deepseek-ai/dsh-topic-recommendation` library computes everything from the verified snapshot; this package owns the model-facing boundary — the bounded request schema, the envelope identity, and the render.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/config.ts`](src/config.ts) | The required-path config schema, its blank check, and the manifest-verified load |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the request schema with upstream normalization, the result envelope schema |
| [`src/tool.ts`](src/tool.ts) | Tool schema, the run, model-facing text, presentation |
| [`src/errors.ts`](src/errors.ts) | The stable coded error the registry normalizes |
| [`src/types.ts`](src/types.ts) | The configuration type |
| [`src/constants.ts`](src/constants.ts) | Tool name and envelope version |

### Request handling

- The request schema mirrors the upstream `RecommendationRequest` field for field and applies its normalization before the engine runs: text is trimmed, `data_quality_flags` is sorted and deduped, and the drug lists are deduped in first-occurrence order.
- Only `disease` is required; every other field defaults to the engine's own "unknown" value, so an omitted field never becomes an invented fact.
- Every call serves the formal (customer-ready) card contract, so a request without a budget returns the budget-confirmation guidance instead of cards.
- The engine's result passes through verbatim: the envelope adds only the `tool` and `metaVersion` identity fields, and the render adds structural field labels around catalog copy.

### Data model

The snapshot is read once, at activation: the file bytes are hashed and checked against the manifest's SHA-256, the format tag and table counts are asserted, and the parsed catalog lives in memory. A call performs no file I/O and no network request; a deployment that swaps the catalog exports a new snapshot and restarts.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Topic recommendation library](../topic-recommendation/README.md) — the engine, catalog read paths, and snapshot loader this tool wraps.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### The taolu_topic_recommendation tool

#### What the model sees

The model sees one `taolu_topic_recommendation` schema whose only required field is `disease`; the fourteen remaining fields — `department`, `intent`, `direction_hint`, `target_if`, `budget_w`, `has_own_data`, `data_quality_flags`, `customer_message`, `mvp_only`, `mvp_route_type`, `study_drugs`, `comparison_drugs`, `target_event`, and `target_soc` — are optional and default to the engine's unknown values. Its description states that answers come from the deployment's manifest-verified catalog snapshot, that card copy is verbatim, and that the tool never promises publication or data fit. The result text carries the guidance line when the engine wrote one, every card's rank, price, delivery cycle, recommendation reason, talking point, and benchmark PMIDs, and the standing notice; the same facts travel as validated `meta` with the `tool` and `metaVersion` identity fields.

#### Token effect

The schema adds one required and fourteen optional properties. A result is bounded by the Top3 card limit and the per-field wire bounds, not by the snapshot's 142 routes; a guidance-state result carries no card text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **A recommendation is not a promise** — a card states the catalog's own price, reason, and talking point; the standing notice on every result says it does not guarantee publication, acceptance, or data fit.
- **Snapshot-only data source** — the tool serves exactly the export the manifest pins; it never connects to the live Feishu catalog, and a deployment updates answers by exporting a new snapshot and restarting.
- **The formal card contract always applies** — every call runs with `formal_only`, so a request without a budget answers `needs_budget_confirmation` instead of informal cards; the upstream engine's unstructured debugging mode is not exposed.
- **Solution texts travel only in metadata** — the rendered text shows each card's reason and talking point; the longer `customer_solution` and `operator_solution` renderings ride the validated `meta` for a proposal page to consume.
- **No session projection** — the package registers no projection key; Web cards derive from the raw events and the persisted result metadata, and a workbench page would add its own projection in a follow-up.
- **Request bounds are protocol ceilings** — the per-field maxima exist so a mistyped argument cannot become an unbounded payload; they sit far above the business vocabulary and are not deployment tunables.
- **Mounted only where its service is composed** — without `tools` (and the `systemPrompt` service `dsh-tools` injects) the fiber stays pending and the tool does not exist.
- **A missing or unverifiable snapshot fails loudly** — activation refuses the composition; nothing silently degrades to a stale or partial catalog.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The specs read the repository's real snapshot `assets/topic/catalog-snapshot.json`, whose bytes are pinned by the sibling manifest's SHA-256, so engine answers are deterministic; `tests/tool.spec.ts` pins the observed mode of the 肺癌 / 4.5 万 / 单细胞 scenario, and a swapped export fails loudly. The wire schema's result side is validated through the registry on every composed call and drives the presentation narrow on replay.

</details>

**Runtime invariant:** No companion is published. The request bounds, the upstream normalization, the verbatim pass-through, and the activation-time manifest verification are asserted by this package's specs, and the tool registry's schema validation owns the output check at every execution.
