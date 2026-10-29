---
description: "Screens the fourteen public-data research routes for one disease against live PubMed evidence with green/yellow/red verdicts and evidence PMIDs, for deployments composing or configuring the taolu_route_screening tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-route-screening

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: has anyone already done each of the fourteen public-data research routes for one disease. The model calls `taolu_route_screening` with an English disease phrase or quoted expansion, an optional route-id subset, and an optional draft. Each route settles as a green/yellow/red verdict from the `dsh-research-rules` kernel — reason, PubMed hit count, and read PMIDs included — or as an explicit `failed` row naming why retrieval did not settle; a settled zero-hit search stays distinct from a failure. A draft whose numbers trace to no count or PMID of this run is refused with `REDLINE_VIOLATION`.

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

Mount the plugin where a session should screen research routes against live PubMed evidence. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones; only the PubMed base URL carries a default, because it is a protocol term (an external service address), not a deployment choice.

### Composition

```yaml
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-route-screening'
  config:
    maxQueryChars: 512
    maxDraftChars: 32768
    pubmedRequestTimeoutMs: 30000
    pubmedMaxArticles: 5
    pubmedMaxTitleChars: 1024
    pubmedMaxAbstractChars: 8192
    pubmedMaxResponseChars: 1048576
```

The row requires the `web` service with a fetch provider (`dsh-web` plus a provider such as `dsh-web-fetch-http`); without it the fiber stays pending and the tool never registers.

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `maxQueryChars` | yes | Character bound on the disease query, ceiling 512 |
| `maxDraftChars` | yes | Character bound on the draft narrative, ceiling 32,768 |
| `pubmedBaseUrl` | no (default `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/`) | PubMed E-utilities base URL; a deployment override points at a mirror or a test stub |
| `pubmedRequestTimeoutMs` | yes | Cooperative timeout of one PubMed request, ceiling 120,000 ms |
| `pubmedMaxArticles` | yes | Articles read per route, ceiling 5 — the screening rules read only the first five articles of a result, so reading more would fetch evidence no rule reads |
| `pubmedMaxTitleChars` | yes | Characters retained from one article title, ceiling 1,024 |
| `pubmedMaxAbstractChars` | yes | Characters retained from one article abstract, ceiling 8,192 |
| `pubmedMaxResponseChars` | yes | Characters read from one PubMed response, ceiling 1,048,576 |

Activation re-checks each numeric bound against the package's ceiling, so a configuration cannot produce a read its own reader would reject.

### Outcomes

Each route row is one of:

| Status | Meaning |
|---|---|
| `green` / `yellow` / `red` | The verdict of the route's screening rule over the settled PubMed evidence, with the kernel's reason text, the total hit count, and the read PMIDs |
| `failed` | The route's PubMed retrieval did not settle (unreachable, timeout, or an unreadable response); the row carries the stable code and, when the search step alone settled, its count — never a verdict |

A settled zero-hit search is a screening outcome (the rule's `red` or `yellow`), strictly distinct from a `failed` row. A call whose every route failed still settles `completed` at the envelope level; the conclusion tallies the failures and states they are not "nobody has done it".

### Failures and recovery

A refused call carries a stable code: `INVALID_INPUT` (a blank, over-bound, or CJK disease query; an empty or unknown route subset; an over-bound draft) or `REDLINE_VIOLATION` (a draft number tracing to no count or PMID of this run, with the offending numbers named). Per-route retrieval failures are data on the row, not thrown: `PUBMED_UNAVAILABLE`, `PUBMED_RATE_LIMITED`, `PUBMED_SERVER_ERROR`, `PUBMED_INVALID_RESPONSE`, or `PUBMED_RESPONSE_OVER_BOUND`. Caller cancellation aborts the whole call as the registry's own `AbortError`. There is no automatic retry: a failed route is re-screened by calling the tool again, and one call never issues more requests than the model asked for.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool screens; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package is the wiring layer over the accepted `dsh-research-rules` kernel: it owns the PubMed retrieval and the tool registration, and every verdict and every red-line refusal comes from the kernel's `classifyRoute` and `checkSection`. The verdicts, thresholds, and reason texts are the kernel's ported behavior, deliberately not reinterpreted here.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/config.ts`](src/config.ts) | The required-bounds config schema and its ceiling check |
| [`src/pubmed.ts`](src/pubmed.ts) | Query composition, the bounded esearch/efetch read over `ctx.web`, the targeted XML field reader |
| [`src/screening.ts`](src/screening.ts) | The run: route resolution, per-route evidence reading and classification, the draft's fact basis |
| [`src/tool.ts`](src/tool.ts) | Tool schema, output schema, model-facing text, presentation |
| [`src/errors.ts`](src/errors.ts) | The stable error identities carried across the tool boundary |
| [`src/constants.ts`](src/constants.ts) | Tool name and envelope version |

### Data model

Each route's search expression is `(<disease query>)[Title/Abstract] AND (<route evidence query>)[Title/Abstract]`, with the disease query wrapped verbatim — quoting and boolean operators inside an expansion are the caller's own composition. A route whose catalogue entry declares no evidence query (bibliometrics) searches the disease alone. `esearch` supplies the total count and at most `pubmedMaxArticles` identifiers; `efetch` then reads exactly those articles, retaining PMID, title, and abstract under their character bounds. The result row carries the verdict, the count, the read PMIDs, the exact search expression, and the retrieval moment, so every number in a report traces to its query.

### Reading and refusal rules

- A positive count with no identifiers is an inconsistent answer: the route fails with `PUBMED_INVALID_RESPONSE` rather than inventing a verdict.
- An article whose PMID or title is absent is dropped rather than reported with an invented one; a settled article step that retains nothing fails the route the same way.
- A provider-capped or over-bound response is never parsed: the retained prefix could look like a smaller, complete answer.
- The draft check grades the narrative against this run's facts alone — each screened route's count and read PMIDs — and a failed route contributes no fact, so a draft cannot cite numbers in a failed route's name.
- The article body is read by a targeted field reader, not a full XML parser: the package adds no XML dependency, and the only retained elements (`PMID`, `ArticleTitle`, `AbstractText`) are cut at their configured bounds.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Research rules](../research-rules/README.md) — the route catalogue, the screening rules, and the red-line check this package wires.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### The taolu_route_screening tool

#### What the model sees

The model sees one `taolu_route_screening` schema with a required `diseaseQuery` string, an optional `routeIds` subset of the fourteen catalogue ids, and an optional `draftText` — no URL, threshold, or evidence-text field exists to fill. Its description states that the tool screens routes against live PubMed evidence, returns per-route verdicts with hit counts and evidence PMIDs, refuses an untraceable draft, and never promises a study outcome. The result text states the tally conclusion, one line per route with its verdict or failure reason and its evidence anchors, the draft-check outcome when a draft was supplied, and the standing limitations; the route reasons and verdict labels are Chinese, matching the catalogue the kernel was ported from.

#### Token effect

The schema adds one required and two optional properties. A result's length follows the fourteen-row route board and the per-field retention bounds: article abstracts are read to decide geo-credential verdicts but never enter the result, which carries PMIDs and counts only.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **A verdict is duplication screening, not feasibility** — the green/yellow/red status is the catalogue rule's reading of bounded PubMed evidence; every result's limitations say the call never establishes that a route will succeed as a study, and the duplicate-check routes (network pharmacology, network toxicology) are always yellow pending a human's drug-specific deduplication.
- **A settled count alone never produces a verdict** — a route whose article step does not settle is `failed`, even when its search step reported hits; conversely a settled zero-hit search is a real verdict (`red` or `yellow` per the rule), never a failure.
- **No automatic retry** — one unsettled PubMed step fails its route and the run reports it; recovery is a fresh tool call, so one call issues at most two requests per requested route.
- **CJK disease queries are refused** — PubMed screening needs an English phrase or expansion, and a CJK query would otherwise produce a misleading all-red board.
- **Routes screen sequentially** — fourteen routes issue twenty-eight sequential requests, keeping the unauthenticated PubMed rate polite; a full board takes as long as the slowest route times.
- **No Session projection in this slice** — the result lives on the tool result and its rendered text; a `taoluRouteScreening` projection key belongs with the research-workbench card that would fold it, and no such card exists yet.
- **Mounted only where its services are composed** — without `tools` and `web` the fiber stays pending and the tool never registers.
- **The fetch provider's decoded-body cap is a deployment prerequisite** — every PubMed read goes through the composed `ctx.web` fetch provider, whose `maxBodyChars` must reach this package's configured `pubmedMaxResponseChars`; a smaller provider cap truncates every large response and the route settles `PUBMED_RESPONSE_OVER_BOUND` instead of a verdict. The shipped taolu product restates the provider row at 2,000,000 characters in its [bundle patch](../../bundle/taolu-web/cordis.patch.yml).

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The article response is read by a targeted field reader instead of `fast-xml-parser` (the sibling `dsh-tool-gbd` precedent): this package was added without a dependency-install step, and the reader retains exactly three element kinds under configured bounds, so the trade is deliberate — less XML coverage for zero new runtime dependencies. Every spec stubs `ctx.web`; none touches the network. The request URLs, retained fields, and per-route bounds are pinned by `tests/screening.spec.ts`, and composition through the vendored Loader by `tests/loader-composition.spec.ts`.

</details>

**Runtime invariant:** No companion is published. The honest-failure rules, the bounded reads, and the red-line refusal are asserted by this package's specs, and the tool registry's schema validation owns the output check at every execution.
