---
description: "The taolu topic-recommendation kernel over an exported catalog snapshot: manifest-verified loading, catalog read paths, and the Top3 recommendation engine ported 1:1 from the upstream Python recommender."
kind: "package-library"
---

# @deepseek-ai/dsh-topic-recommendation

English | [中文](README.zh.md)

## Summary

The taolu topic-recommendation kernel, ported 1:1 from the upstream Python `RecommendationEngine`. One manifest-verified catalog snapshot in, one recommendation result out: a Top3 of route cards with customer and operator renderings, or the honest guidance state naming what is missing. Eligible disease-route pairing, budget tiers, score and tie rules, campaign and delisting filters, MVP-test and formal-card gates, and every business string mirror the upstream field for field, pinned by Python oracle fixtures. The package registers nothing, holds no state, and reaches no network.

## Table of Contents

- [Use this package](#use-this-package)
- [API](#api)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

It is a **library, not a service or plugin**: no `ctx`, registers nothing, and every input arrives as an argument. The snapshot is the only data source, and a snapshot is only consumed together with its manifest: the file bytes are hashed and checked against the manifest before parsing, so a stale or tampered export fails loud instead of silently serving old data.

```ts
import { RecommendationEngine, SnapshotCatalogDatabase, readCatalogSnapshot } from '@deepseek-ai/dsh-topic-recommendation'

const snapshot = readCatalogSnapshot('C:/deploy/topic/catalog-snapshot.json')
const engine = new RecommendationEngine(new SnapshotCatalogDatabase(snapshot))
const result = engine.recommend({
  department: '呼吸科',
  disease: '肺癌',
  intent: 'unspecified',
  target_if: null,
  data_quality_flags: [],
  customer_message: '预算大概四万五，希望做单细胞',
  formal_only: true,
  budget_w: 4.5,
  direction_hint: '单细胞',
})
result.mode // 'routine_recommendation' or an honest guidance state such as 'needs_budget_confirmation'
result.cards[0]?.recommendation_reason // business copy, word-for-word the upstream wording
```

Request fields arrive already validated: the upstream pydantic model strips text, sorts `data_quality_flags`, and dedupes the drug lists before the engine runs, and this library trusts that normalization the same way the upstream engine does.

<a id="api"></a>
## API

| Export | Role |
|---|---|
| `readCatalogSnapshot(path, options?)` | Reads a `dsh-taolu/catalog-snapshot@1` file and verifies it against its manifest: SHA-256 first, then format and table counts. |
| `parseCatalogSnapshot(contents)` | Pure parse of snapshot text with the same fidelity assertions and row validation, no file access. |
| `CATALOG_SNAPSHOT_FORMAT` | The format tag every accepted snapshot and manifest carries. |
| `SnapshotCatalogDatabase` | The upstream `CatalogDatabase` read paths over a parsed snapshot: `summary()`, `listRoutes({ active_only })`, `listDiseaseEvidence(diseases?)`, `listDepartmentDiseases(department)`, with the SQL filters, grouping, and sort orders preserved. |
| `RecommendationEngine` | The ported decision kernel; `recommend(input)` returns a `RecommendationResult`. |
| `RecommendationRequest`, `RecommendationCard`, `RecommendationResult` | The domain contracts, field for field with the upstream models. |
| `quality_flag_label(flag)` | Human label of one data-quality requirement; `manual:` flags become human-confirmation reminders. |
| `QUALITY_FLAG_LABELS`, `ROUTE_FAMILY_LABELS` | The two label vocabularies, entry for entry with the upstream dicts. |
| `_ROUTE_TAG_TERMS`, `_AI_TAG_TERMS` | The route-family and AI keyword tables the engine matches on; upstream names kept for line-by-line diffing. |
| `CatalogRouteRow`, `DiseaseEvidenceRow`, `DepartmentDiseaseRow` | Raw snapshot row shapes, measured across every exported row. |
| `TopicRecommendationConfig` | The injected `catalogSnapshotPath` a future composition supplies. |

<a id="model-experience"></a>
## Model Experience

None, as the package computes recommendation results from caller-supplied snapshot data and registers no prompt, tool schema, or session event; its consumers own every model-facing use of a result.

#### KV Cache effect

No direct invalidation; the consumers that put a recommendation result into a request own any change to it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Snapshot-only data source** — this port consumes only the exported `assets/topic/catalog-snapshot.json`; it never connects to the live Feishu catalog. The upstream invariant "refuse to fall back to a stale catalog when the live source cannot be read" therefore appears here as "only consume a snapshot whose bytes match the manifest-pinned SHA-256 and table counts"; anything else fails at load.
- **Read paths only** — the port mirrors the four `CatalogDatabase` reads the engine needs (`list_routes`, `list_disease_evidence`, `list_department_diseases`, the `catalog_source` part of `summary()`). Writes, access keys, audit, consultation logs, and sync runs have no snapshot equivalent and are absent; `summary()` therefore has no disease-alias count and no last-sync metadata.
- **Two dead upstream helpers are not ported** — `_formal_route_focus_score` and `_mvp_route_order` have zero call sites in the upstream tree, so the port omits them instead of shipping dead code.
- **A set of upstream guards is folded as provably unreachable** — the port's own admission and guard code proves each one dead, and every fold site carries its proof inline: `formal_only` implies a budget (the structured guard returns first) and the structured budget filter implies a non-empty selected price; the Top3 slice implies ranks 1–3 (opening phrase and rank label); route admission implies a non-null score and a non-empty delivery cycle; MVP admission implies non-empty `score_band` and `data_type`; a formal render with an empty requested disease implies a non-blank department (the candidates guard), so the `当前科室` fallbacks in the professional prefix and intro are dead; `scoreRange`'s third capture group is non-optional in its pattern; and `formatG`'s exponential mantissa always carries a dot from `toExponential(5)`. The oracle fixtures pin behavior on every reachable input, and the port holds the per-file 100% statement/branch/function/line coverage bar under `pnpm vitest run --coverage --coverage.include="packages/taolu/topic-recommendation/src/**" packages/taolu/topic-recommendation`.
- **`needs_data_confirmation` is unreachable on the current snapshot** — every disease with approved evidence also matches at least one active zero-requirement route, so the plain catalog can never filter to an empty eligible set. The branch is pinned by synthetic tests, and the oracle exercises it through the engine's documented `live_routes` parameter with real routes.
- **The current export holds no MVP-test or pending-literature routes** — so the oracle's MVP scenario can only reach the honest no-whitelist guidance, and `待补文献` exclusion is pinned by synthetic tests. The MVP render paths themselves are exercised against synthetic MVP-complete routes.
- **Blank-check semantics follow JavaScript, not Python** — text-blank tests use `String.trim()`, whose whitespace set differs from Python's `str.strip()` on exotic control characters; no exported row or business string hits the difference.
- **Request normalization lives upstream** — stripping, flag sorting, and drug-list deduplication belong to the pydantic model, not this library. The future gateway card owns validating requests before calling `recommend`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The oracle pair `tests/fixtures/oracle/{requests,expected}.json` records the upstream Python engine's answers for 16 scenarios and lives under `tests/oracle/run_oracle.py`. Regenerate with the source checkout's venv interpreter, which keeps the source repo read-only (`PYTHONDONTWRITEBYTECODE=1`, sqlite copied to `%TEMP%` first):

```sh
PYTHONDONTWRITEBYTECODE=1 D:/claude/yunying/.venv/Scripts/python.exe packages/taolu/topic-recommendation/tests/oracle/run_oracle.py gen --fixtures-dir packages/taolu/topic-recommendation/tests/fixtures/oracle
```

A field that differs between the TypeScript output and `expected.json` means the port is wrong — fix the port, never the fixture. The Python leg of the spec self-skips on machines without the source checkout; the fixture comparison itself always runs. Engine methods keep the upstream snake_case names so the port can be diffed against `topic_recommender/recommendation.py` line by line. The runtime vocabularies live in `src/engine.ts` (re-exported from the package root) because `src/types.ts` holds types only; the unit suites drive every engine branch to the per-file 100% coverage bar, including each folded guard's reachability proof.

</details>

**Runtime invariant:** No companion is published. This pure library owns no event stream or mutable runtime data, and its results are a function of the verified snapshot and the arguments alone, so the oracle and unit tests are the whole check.
