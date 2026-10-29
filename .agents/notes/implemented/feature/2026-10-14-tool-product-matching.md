# Agent Note: The product-matching decision tree reaches the model as taolu_product_match

Status: implemented

English | [中文](2026-10-14-tool-product-matching.zh.md)

## Problem

The judgment layer's third component was wired last for a reason: `@deepseek-ai/dsh-product-matching` ports the yunying pre-sales decision tree 1:1 with a Python-oracle fixture pinning every reason and constraint sentence (see [the port proposal](../../proposed/feature/2026-09-15-product-match-port.md)), yet it stayed a pure library — during a full-library research round the model had no way to match a client profile to a product recommendation, so the verdict row's recommendation column defined by `architect/specs/research-business-logic.md` lacked its product data source (gap G1, `architect/plans/JUDGE-WIRE-001.json` row E3). Wiring it had to preserve the port's core guarantee — every Chinese business string verbatim, nothing invented — and answer one honesty question the library leaves to its consumer: when the tree falls back to the manual research review, what stops the model from dressing the hand-off up as a recommendation, or as a "no product fits" verdict?

## Decision

A new zero-configuration tool package, `@deepseek-ai/dsh-tool-product-matching` (`packages/taolu/tool-product-matching/`), registers one tool, `taolu_product_match`, following the zero-config validator precedent of `@deepseek-ai/dsh-tool-research-report`.

### The tool is a thin relay, and the envelope proves it

`matchProducts` and `fundPath` decide everything. The result envelope carries only the protocol identity (`tool`, `metaVersion`), a derived `status`, the tree's `matches`, the role's `fund_path`, and standing `limitations`; match and fund entries keep the library's snake_case field names and every value verbatim — quotation, reason, deliverable, selling point, constraint, capability tags, eligibility conditions. The one derived field is `status`: `matched` when the tree recommends at least one product, `manual_review` when every match is the fallback. The manual-review settlement also gains a limitations line stating the reading the honesty question demands: the hand-off is a hand-off, never a "no product fits" claim. The rendered text prints only facts a match actually carries, so the manual review's empty constraint and capability list leave no blank lines.

### Zero configuration, because the data compiles in

The product catalogue and fund rules compile into the library; its upstream YAML loader is deliberately not ported, so no directory path exists for a config to name. The package exports no `Config`, runs no activation check, and mounts as a bare cordis.yml row — the loader-composition spec boots exactly that row. Every bound is a protocol constant in `src/wire.ts`, not a deployment tunable.

### Bounds live in the body, and the schema is a drift alarm

The registry's parameter-schema dialect carries no length or count keyword, so the zod `profileSchema` in `src/wire.ts` is the authority the bounds answer to — the same split `parseReport` owns in the research-report tool. The schema mirrors `ClientProfile` field by field (six required, forty optional, `grant_deadline_days` an integer of 0..36,500 or `null`; tag fields 256 characters, free-text fields 2048), and both the profile object and the request root are strict: a key the contract does not declare settles as `INVALID_INPUT` (a `HarnessError` subclass carries the code onto the durable `tool/result` event), while structural violations settle earlier as the registry's `INVALID_ARGS`. A profile field added upstream therefore fails loudly at this boundary until the schema learns it, which is the intended alarm.

### What the package deliberately does not do

No session projection (no client page folds product matches today; the durable envelope on `tool/result.meta` is the only artifact), no gateway mode (the computation is a synchronous deterministic tree walk), no cancellation handling (there is no cancellation point inside a pure computation), and no relevance output — `relevantProductIds`/`productRelevanceReason` answer which products a customer report should show, a question the report layer can ask the library directly when it needs it.

## Alternatives considered

- **A catalogue-path config.** Rejected: the library's compiled-in data is the landing point of 「报价与商务承诺以业务负责人更新为准」; a directory path would invent a second catalogue source the port deliberately dropped, and the plan review struck the same dead config from the card (M3).
- **Relevance ids and reasons in the envelope.** Given up: the envelope would pin a surface with no current consumer, and the values stay one library call away for the report layer that owns them.
- **A `taoluProductMatch` session projection like tool-mr's.** Given up: a projection exists to feed a client surface; folding matches nobody renders restates what the durable envelope already carries.
- **Forty-six flat top-level parameters instead of one `profile` object.** Given up: the object mirrors the library contract one-to-one, keeps the tool signature readable, and gives the strict-key rejection one home.

## Consequences

- The model can close the verdict row's product column during a research round; a profile that reaches no product path settles as `manual_review` with the hand-off stated, so an incomplete picture reads as incomplete rather than as a negative answer.
- Input honesty is enforced in the operation that makes it: over-bound or unknown fields never reach the tree, and the failure code survives on the durable record.
- The fixture-alignment spec samples 12 of the library's 37 oracle profiles — one or more per decision-tree branch family, both statuses included — and asserts the tool result equals direct `matchProducts`/`fundPath` output field by field, so a relay that rewrites a single character fails a test.
- Mounting the tool in the four presets, the registration surface (paths, references, lockfile, gates, catalogs), and the composition-assertion extension belong to the architect rows of `JUDGE-WIRE-001`; the verdict-format consumer is [the research-report verdict note](2026-10-14-research-report-verdict.md).
- Supersedes none: the package applies the zero-config validator and [client-derived presentation](../architecture/2026-08-23-client-derived-tool-presentation.md) precedents to the product-matching surface.

## Testing

The specs were written before the implementation and failed red on the absent modules; after the implementation the package runs 34 specs green: fixture alignment and schema bounds (`tests/product-match.spec.ts`), the registered tool through the real registry with its failure identities and presenters (`tests/tool.spec.ts`), and a real Loader boot of the zero-config row including disposal (`tests/loader-composition.spec.ts`). `tsc -b` on the package exits 0, and the package's `src/` holds per-file 100% statement/branch/function/line coverage, with two annotated `v8 ignore` sites where the tree's always-set optional fields make a default branch unreachable.
