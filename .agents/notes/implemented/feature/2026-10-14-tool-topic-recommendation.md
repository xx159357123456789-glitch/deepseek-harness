# Agent Note: The topic-recommendation engine reaches the model as taolu_topic_recommendation

Status: implemented

English | [中文](2026-10-14-tool-topic-recommendation.zh.md)

## Problem

The judgment layer's second component stayed a pure library: `@deepseek-ai/dsh-topic-recommendation` ports the yunying `RecommendationEngine` 1:1 with a Python-oracle fixture pinning every card and guidance sentence (see [the port proposal](../../proposed/feature/2026-09-15-topic-rec-port.md)), but during a full-library research round the model had no way to turn one disease/budget/direction request into Top3 route cards or an honest guidance state, so the verdict row's recommendation column defined by `architect/specs/research-business-logic.md` lacked its topic data source (gap G1, `architect/plans/JUDGE-WIRE-001.json` row E2). Wiring it had to preserve the port's core guarantee — every business string verbatim, nothing invented — and the upstream rule that a stale catalog is never served: a snapshot is consumed only when its bytes match the manifest's SHA-256.

## Decision

A new tool package, `@deepseek-ai/dsh-tool-topic-recommendation` (`packages/taolu/tool-topic-recommendation/`), registers one tool, `taolu_topic_recommendation`, structured after the `@deepseek-ai/dsh-tool-mr` template.

### The tool is a thin relay, and the envelope proves it

`RecommendationEngine.recommend` decides everything. The result envelope adds only the protocol identity (`tool`, `metaVersion`); the five mirrored fields — `mode`, `catalog_source`, `notice`, `guidance`, `cards` — pass through verbatim, and the spec asserts field equality against a direct engine call so a relay that rewrites a single character fails. Guidance states are never default-filled, and the render adds structural field labels around catalog copy only. Every call serves the formal customer-ready card contract (`formal_only: true`), matching the library README's deployment example: with no budget the answer is `needs_budget_confirmation` rather than unbudgeted cards, and a budget of 10 万元 or more routes to human consultation.

### One required configuration, verified at activation

`catalogSnapshotPath` is the package's only config: required in the schemastery `Config` with no default, blank-checked, then read and manifest-verified at activation — SHA-256 first, then format and table counts — so a deployment that cannot serve the pinned export fails at load with `INVALID_CATALOG_SNAPSHOT`, never at the first tool call. The verified snapshot lives in memory; a call performs no file I/O and no network request.

### Bounds live in the body, and the schema is a drift alarm

The registry's parameter-schema dialect carries no length or count keyword, so the zod `requestSchema` in `src/wire.ts` is the authority the bounds answer to — the same split tool-mr's wire module owns. The schema mirrors the upstream `RecommendationRequest` field for field and applies the normalization the library trusts its caller to apply: text is trimmed, `data_quality_flags` is sorted and deduped, and the drug lists are deduped in first-occurrence order. Only `disease` is required; every other field defaults to the engine's own "unknown" value, so an omitted field never becomes an invented fact. Every field is bounded and the root object is strict: an over-bound value, an off-vocabulary enum, or an unknown key settles as `INVALID_INPUT` (a `HarnessError` subclass carries the code onto the durable `tool/result` event), while structural type violations settle earlier as the registry's `INVALID_ARGS`. A request field added upstream therefore fails loudly at this boundary until the schema learns it, which is the intended alarm.

### What the package deliberately does not do

No session projection (no client page folds recommendation results today; the durable envelope on `tool/result.meta` is the only artifact, per the [client-derived presentation](../architecture/2026-08-23-client-derived-tool-presentation.md) precedent), no gateway mode (the computation is a synchronous deterministic read over the verified snapshot), and no per-call reload (the manifest pins the exact bytes, so a changed file is a new deployment, not a refreshable source).

## Alternatives considered

- **A hidden default snapshot path.** Rejected: the path is deployment data; the library ships no default and the config schema mirrors that, so an unconfigured row fails at load instead of guessing a location.
- **Re-reading and re-verifying the snapshot on every call.** Rejected: the manifest pins exact bytes, so a per-call reload can only re-confirm the same catalog or fail; activation-time verification is the honest reading of the upstream "never serve a stale catalog" rule, and calls stay I/O-free.
- **Exposing `formal_only` as a parameter.** Given up: the deployment is the pre-sale composition, which always wants customer-ready cards; exposing the switch would let a call drop the budget guard, because the unstructured mode filters on confirmed data-quality flags instead of forcing the budget question.
- **A `taoluTopic` session projection like tool-mr's.** Given up: a projection exists to feed a client surface; folding recommendations nobody renders restates what the durable envelope already carries.

## Consequences

- The model can fill the verdict row's recommendation column with Top3 route cards during a research round; every shortfall settles as one of six guidance states whose text names the missing input, so an incomplete picture reads as incomplete rather than as a negative answer.
- Input honesty is enforced in the operation that makes it: over-bound, off-vocabulary, or unknown fields never reach the engine, and the failure code survives on the durable record.
- The ticket scenario (肺癌, budget 4.5 万元, direction hint 单细胞) returns `routine_recommendation` with three cards over the manifest-pinned snapshot; the spec pins that observed mode so a swapped export fails loudly.
- Mounting the tool in the four presets, the registration surface (paths, references, lockfile, gates, catalogs), and the composition-assertion extension belong to the architect rows of `JUDGE-WIRE-001`; the verdict-format consumer is [the research-report verdict note](2026-10-14-research-report-verdict.md).
- Supersedes none: the package applies the tool-mr wiring template and the client-derived presentation precedent to the topic-recommendation surface; the library itself is unchanged, and [its port proposal](../../proposed/feature/2026-09-15-topic-rec-port.md) owns the engine guarantees.

## Testing

The specs were written before the implementation and failed red on the absent modules; after the implementation the package runs 22 specs green: real-snapshot scenarios with manifest-verification assertions and verbatim field equality against direct engine calls, schema bounds, and normalization (`tests/tool.spec.ts`), and a real Loader boot of the configured row — successful registry calls, typed and over-bound rejections, unconfigured, blank, and unreadable activation failures, and disposal (`tests/loader-composition.spec.ts`). `tsc -b` on the package exits 0, and the package's `src/` holds per-file 100% statement/branch/function/line coverage with one annotated `v8 ignore` site (a defensive non-Error fallback the loader cannot produce).
