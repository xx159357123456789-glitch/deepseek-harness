# Agent Note: Porting the product-match decision tree as compiled-data TypeScript

Status: proposed

English | [中文](2026-09-15-product-match-port.zh.md)

## Problem

The pre-sales product recommendation upstream in `D:\claude\yunying` is Python: a decision tree (`core/product_matcher.py` `match_products`), a customer-facing relevance boundary (`core/product_relevance.py`), a fund-path lookup (`fund_path`), and two runtime YAML loads (`config/products.yaml` with the quotations, `config/fund_rules.yaml`). The harness deployment needs the same behavior as a pure TypeScript library under `packages/taolu/product-matching`, whose skeleton (`MIG-RECO-SCAFFOLD-001`, see [2026-09-15-migration-scaffold-topic-product](2026-09-15-migration-scaffold-topic-product.md)) deliberately shipped types only and deferred everything else to `architect/plans/MIG-PRODUCT-MATCH-001.json`. Two risks make a naive transcription untrustworthy: silently drifting Chinese business copy (a recommendation reason that differs by one character changes what a member reads), and importing the upstream YAML at runtime, which would couple the harness to a foreign checkout's file layout.

## Proposal

Port the three functions 1:1 into `packages/taolu/product-matching` with the data as compiled modules, following the `research-rules/src/routes.ts` paradigm: `src/products-data.ts` and `src/fund-rules-data.ts` hold every YAML value verbatim (names, quotations, constraints, customer copy, conditions), so the package keeps zero runtime IO, zero YAML dependency, and zero new dependencies. `matchProducts`, `relevantProductIds`/`productRelevanceReason`, and `fundPath` mirror the upstream branch structure, guard order, and every reason/constraint string character for character; `ClientProfile` keeps snake_case upstream field names because the fixture data keys them.

Equivalence is pinned by an oracle, not by transcription review: `tests/oracle/run_oracle.py` imports the upstream package through `sys.path` injection under `PYTHONDONTWRITEBYTECODE=1` (zero writes to the read-only checkout), records `match_products`/`relevant_product_ids`/`product_relevance_reason`/`fund_path` output for 37 fixture profiles covering every branch into `tests/fixtures/oracle/expected.json`, and `tests/oracle.spec.ts` replays the same profiles through the port asserting field-by-field equality with the first differing field reported. CI needs neither Python nor the upstream checkout; regenerating the fixture is a maintainer command documented in the README Dev Note.

Two upstream defensive checks are folded rather than transcribed, each provably unreachable: the `_append` duplicate guard (each upstream branch appends distinct product ids at most once, so `product_id in matches` is always false) and the fund-path category filter (`if category_id in by_id` — the compiled path ids all name compiled categories, an invariant the spec asserts). The port keeps the scope gate inside `_append`, which is reachable, and documents both folds in JSDoc.

## Verification

`pnpm vitest run packages/taolu/product-matching` is green (85 specs: 37 oracle profiles plus behavior specs); `tsc -b tsconfig.host.json` exits 0 with no emit into `src/`; the documentation gates (summaries, model experience, limitations, md-wrap, translation pairing, agent-note format/classification) pass; the package clears the per-file 100% coverage bar with no coverage-driven weakening of the port. Beyond the committed fixtures, a seeded 4000-profile randomized sweep over role × goal × timeline × learning preference × weekly hours × foundation signals × evaluation scope × grant deadline (run from `%TEMP%`, recorded by the same Python oracle, replayed through the port) reported all cases field-by-field equal, including the folded-check paths; the sweep script is evidence tooling in temp space, not a committed asset. `git -C D:\claude\yunying status --porcelain` is captured before and after with no additions attributable to this port.

## Acceptance criteria

- `packages/taolu/product-matching` exports `matchProducts`, `relevantProductIds`, `productRelevanceReason`, `fundPath`, the compiled `PRODUCTS`/`FUND_CATEGORIES`/`FUND_PATHS` data, and the ported types; `src/**` greps clean of YAML parsing, file IO, env reads, and model calls, and `package.json` gains no dependency.
- `tests/oracle.spec.ts` asserts field-by-field equality against `expected.json` for all 37 profiles — matches (including `constraint` sentences and `capabilities`), relevance ids in `DISPLAY_ORDER`, all six per-product reason sentences, and fund paths — and fails with both values on the first differing field.
- The README states the compile-time-snapshot limitation: upstream YAML edits reach this package only through recompiling the data modules, which is where 「报价与商务承诺以业务负责人更新为准」 lands.
- The upstream working tree's `git status --porcelain` set is unchanged by this work: copy, not cut.

## Risks

Data drift: upstream may re-price products or edit fund rules without touching this repo, and the port then answers with stale quotations — the README Known Limitations entry names the recompile step as the update path, and the snapshot records its business version (`2026-07-31`). Divergence risk beyond the fixtures is bounded by the randomized sweep but not eliminated for input shapes outside the enumerated dimensions (all free-text fields are opaque to the decision tree, which only membership-tests enumerated answers). If upstream grows a branch that reads a new profile field, `ClientProfile` must gain it and the oracle fixtures must cover the new branch before the port claims equivalence again.

## Alternatives considered

- Runtime YAML loading with an injected snapshot path (the `topic-recommendation` shape): rejected because the products data is small and version-stable, and a compiled module deletes the loader, the config validation, and the deployment coupling instead of managing them; the two sibling packages stay asymmetric on purpose, as the scaffold note records.
- Trusting a hand transcription plus unit tests, without the Python oracle: rejected because the failure mode it hides — one drifted character in dozens of business sentences — is exactly what the oracle makes mechanically impossible to merge.
- Keeping the two unreachable guards verbatim: rejected because the repo's per-file 100% branch gate treats provably-dead branches as uncoverable debt; the folds are documented and behavior-proven instead.
