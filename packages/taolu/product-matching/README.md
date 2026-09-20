---
description: "Deterministic pre-sales product matching ported 1:1 from the yunying decision tree; a pure library over compiled-in data."
kind: "package-library"
---

# @deepseek-ai/dsh-product-matching

English | [中文](README.zh.md)

## Summary

This package ports the yunying pre-sales product recommendation as a pure TypeScript library: `matchProducts` walks the graduation, publish, grant, and skill decision tree with a safe manual-review fallback, `relevantProductIds`/`productRelevanceReason` draw the customer-facing relevance boundary, and `fundPath` proposes fund-application categories per role. The products catalogue (quotations included) and fund rules compile into the package; there is no runtime IO, no config, and no language-model call. A Python oracle test pins the port field by field.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The package is a **library, not a service or plugin**: no `ctx`, registers nothing, reads no file at runtime, and reaches no network.

```ts
import { fundPath, matchProducts, productRelevanceReason, relevantProductIds } from '@deepseek-ai/dsh-product-matching'
import type { ClientProfile } from '@deepseek-ai/dsh-product-matching'

// The six V1-required fields; every later field is optional with the upstream default.
const profile: ClientProfile = {
  role: '硕士在读',
  disease: '三阴性乳腺癌',
  goal: '毕业',
  data_situation: '有测序数据',
  budget: '10W内',
  timeline: '1年内',
  has_degree_delivery: '是',
}

const matches = matchProducts(profile) // primary + alternatives, or the manual-review fallback
const relevant = relevantProductIds(profile) // customer-visible ids in DISPLAY_ORDER
const reason = productRelevanceReason(profile, 'shuobo') // one customer-facing sentence
const funds = fundPath(profile) // proposed fund categories for the profile's role
```

Business strings — role names, enumerated answers, recommendation reasons, constraint sentences, quotations — are data, not UI copy, and keep the upstream Chinese wording verbatim. The decision tree, relevance rules, and every catalogue value port `D:\claude\yunying` (`core/product_matcher.py`, `core/product_relevance.py`, `config/products.yaml`, `config/fund_rules.yaml`) 1:1; `tests/oracle.spec.ts` replays 37 fixture profiles against the original Python implementation's recorded output and asserts field-by-field equality, including every reason and constraint sentence.

<a id="model-experience"></a>
## Model Experience

None, as the package is a deterministic decision-tree library over compiled-in data; it registers no prompt, tool schema, or session event, and its consumers own every model-facing use of a profile or a match.

#### KV Cache effect

No direct invalidation; the consumers that put a profile or a match into a request own any change to it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The catalogue and fund rules are a compile-time snapshot** — `src/products-data.ts` and `src/fund-rules-data.ts` compile `D:\claude\yunying\config\products.yaml` (business version `2026-07-31`) and `config/fund_rules.yaml` into the package. Upstream YAML edits do not reach this package until someone recompiles those modules; this is the landing point of 「报价与商务承诺以业务负责人更新为准」 — the snapshot mirrors the business owner's updates, it never invents or tracks them.
- **No gateway endpoint or UI ships here** — the package exposes the deterministic matching library only; the recommendation gateway and client surfaces belong to later cards of the same migration (`architect/plans/MIG-PRODUCT-MATCH-001.json` scopes this card to the library).
- **Two upstream defensive checks are folded** — the `_append` duplicate guard that no upstream call site can reach (each branch appends a product at most once) and the fund-path category filter that the compiled data makes total are documented in the module JSDoc; the oracle test proves the port's output equal over every reachable input.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`ClientProfile` is ported from the frozen dataclass in `core/report.py`: the first six fields are the upstream V1 required core, every later field is optional because the upstream dataclass defaults it to `''` (`null` for `grant_deadline_days`), and an absent field means that default. `matchProducts` mirrors `match_products`, `relevantProductIds`/`productRelevanceReason` mirror `core/product_relevance.py`, and `fundPath` mirrors `fund_path`. Regenerate the oracle fixture with the upstream venv interpreter and bytecode writing disabled: `PYTHONDONTWRITEBYTECODE=1 D:\claude\yunying\.venv\Scripts\python.exe tests/oracle/run_oracle.py` — the runner reads the upstream sources through `sys.path` injection and writes only `tests/fixtures/oracle/expected.json`.

</details>
