---
description: "Research route catalogue, screening-rule dispatch, and red-line numeric provenance for the taolu tools."
kind: "package-library"
---

# @deepseek-ai/dsh-research-rules

English | [中文](README.zh.md)

## Summary

The research routes as data, plus the two checks that decide what a route needs. Each of the fourteen routes declares a name, a starting price, an evidence query, and the screening rule that judges it; five rules cover all fourteen, so a new route is a data edit. Screening turns one retrieved result into a green, yellow, or red verdict with the reason a report carries. The red-line check refuses a narrative whose numbers cannot be traced to a fact. The package registers nothing, reads no file, and reaches no network.

## Table of Contents

- [Use this package](#use-this-package)
- [API](#api)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

It is a **library, not a service or plugin**: no `ctx`, registers nothing, holds no state beyond the compiled catalogue.

Screening reads only what a rule uses. A caller hands over a result whose articles carry a PMID, a title, and an abstract — no PubMed client is involved, and this package never fetches anything.

```ts
import { classifyRoute, checkSection, filterRelevantArticles } from '@deepseek-ai/dsh-research-rules'

classifyRoute('bibliometric', { count: 300, articles: [] }).status   // 'green'
classifyRoute('bibliometric', { count: 299, articles: [] }).status   // 'yellow'
filterRelevantArticles('transcriptomics', result, '"DIFFUSE glioma"')
checkSection({ key: 'assessment', facts: [{ label: '文献数', value: '12', ref: '' }], narrative: '检索到 12 篇。', missing: '' })  // []
```

`greenMinimum` is absent when the source catalogue declares no `green_minimum`, so the screening rule applies the source default of 1. The same applies to `checkSection`: a section whose `missing` reason is non-empty has no real narrative and is never graded.

<a id="api"></a>
## API

| Export | Role |
|---|---|
| `RESEARCH_ROUTES`, `ROUTE_IDS` | The fourteen routes keyed by id, and their ids in catalogue order. |
| `MANUAL_REQUIREMENTS` | The seven requirements public data cannot screen and a human must handle. |
| `REGULAR_DELIVERY_MONTHS` | Delivery months keyed by target impact-factor band. |
| `findRoute(id)`, `isRouteId(id)` | Look one route up, and test whether a value names one. |
| `isManualSnowballRequirement(text)` | Whether a trimmed requirement is one of `MANUAL_REQUIREMENTS`. |
| `standardDeliveryMonths(targetIf)` | The months for a band, or `''` for an unknown one. |
| `classifyRoute(routeId, result)` | The green/yellow/red verdict, reason, count, and evidence PMIDs for one route. |
| `filterRelevantArticles(routeId, result, diseaseQuery)` | The first five articles whose abstract proves the disease context and the route. |
| `extractQueryPhrases(query)` | The quoted phrases of a disease query, or the whole trimmed query, or `[]`. |
| `ROUTE_EVIDENCE_TERMS`, `DATABASE_ROUTES`, `TITLE_DISEASE_ROUTES` | The terms that evidence a route, and the route sets that need the disease in the title. |
| `checkSection(section)` | One message per narrative number with no fact to trace to; `[]` means it passes. |
| `checkReportSections(sections)` | Failing section keys to their violations; passing sections are absent. |
| `ResearchRoute`, `RouteScreening`, `ScreeningArticle`, `ScreeningSearchResult` | The catalogue entry and the screening input and output. |
| `RedlineFact`, `RedlineSection`, `ScreeningRule`, `ScreeningStatus`, `RouteId` | The red-line input, the five rule names, the three verdicts, and the route ids. |

<a id="model-experience"></a>
## Model Experience

None, as the package only judges caller-supplied routes, articles, and narratives and registers no prompt, tool schema, or session event; its consumers own every model-facing use of a verdict.

#### KV Cache effect

No direct invalidation; the consumers that put a verdict or a red-line violation into a request own any change to it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **A verdict is abstract-level, not full-text** — screening reads the title and abstract of at most the first five articles. Study design, fields, and novelty still need a human reviewer, and the reason text says so rather than implying a completed appraisal.
- **The default green threshold stays 1 for most routes** — only `mr`, `meta`, and `bibliometric` declare a `green_minimum`; every other route turns green as soon as one relevant article survives filtering. This is the source behaviour, ported rather than corrected.
- **`database_literature` carries an unreachable branch** — the combined `direct_literature`/`database_literature` branch tests the same count condition twice, so its `state` is always `green` and the `yellow` alternative cannot be reached. The quirk is preserved and pinned by the fixture.
- **The usage and negation windows are character counts, not words** — a database term is judged by whether a usage or negation marker falls within a fixed character window around it, so wording far from the term does not count either way.
- **`filterRelevantArticles` short-circuits to `[]` without a disease phrase** — an empty or blank `diseaseQuery` yields no phrases and therefore no articles, before any article is examined.
- **`clinical_ml` is a database route with no evidence terms** — it is listed in `DATABASE_ROUTES` while `ROUTE_EVIDENCE_TERMS` declares nothing for it, so its screening depends on the title-disease rule alone. The source declares it the same way.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/fixtures/equivalence.json` records the answers of the original Python modules, and `tests/routes.spec.ts`, `tests/screening.spec.ts`, and `tests/redline.spec.ts` assert the port against it. Regenerate with `py -3 packages/taolu/research-rules/tests/fixtures/generate_fixtures.py`; the generator refuses to write a fixture that dropped a screening rule, a `green_minimum` boundary, or a negated route-usage case. A mismatch means the port is wrong, so fix the port rather than the fixture.

</details>

**Runtime invariant:** No companion is published. This pure library owns no event stream or mutable runtime data, and its results are a function of the catalogue and arguments alone, so the unit tests over the fixture are the whole check.
