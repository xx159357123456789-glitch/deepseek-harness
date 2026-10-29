# Agent Note: Route screening tool wires research-rules to bounded PubMed reads

Status: implemented

English | [中文](2026-10-14-tool-route-screening.zh.md)

## Problem

The presales research funnel's duplication-screening layer existed only as the accepted pure library `dsh-research-rules` (route catalogue, `classifyRoute`, red-line check — see [its proposal](../../proposed/feature/2026-09-13-taolu-research-rules.md)): no tool reached it, so the model could not answer "has anyone already done this route for this disease" with traceable evidence, and a drafted verdict could cite numbers from nowhere.

## Decision

`@deepseek-ai/dsh-tool-route-screening` (`packages/taolu/tool-route-screening`) registers `taolu_route_screening`. One call takes an English disease phrase or quoted expansion, an optional subset of the fourteen catalogue route ids (resolved explicitly: omitted means the whole catalogue, output always in catalogue order), and an optional draft narrative. Per route the tool composes `(<disease>)[Title/Abstract] AND (<route evidence query>)[Title/Abstract]` — the disease query wrapped verbatim so expansion quotes and boolean operators survive — reads the count and bounded identifiers through `esearch`, then reads at most `pubmedMaxArticles` (ceiling 5, because the kernel screens only the first five) bounded abstracts through `efetch`, and hands `{count, articles}` to `classifyRoute`. Every row carries the verdict, reason, count, read PMIDs, the exact search expression, and the retrieval moment, so each number in a report traces to its query.

Honest failure is structural: any unsettled PubMed step (unreachable, timeout past `pubmedRequestTimeoutMs`, non-2xx, provider-capped or over-bound body, an unreadable or inconsistent response — including a positive count with no identifiers) settles the route as a `failed` row with a stable `PUBMED_*` code and never a verdict, while a settled zero-hit search is a real `red`/`yellow` verdict. A supplied draft is graded by the kernel's red-line check against this run's facts alone (each screened route's count and read PMIDs; failed routes contribute none); a number with no source refuses the whole call with `REDLINE_VIOLATION`. CJK disease queries are refused with `INVALID_INPUT` rather than screened into a misleading all-red board.

Two deliberate subtractions: no automatic retry (a failed route is data; recovery is a fresh call, so one call never issues more requests than the model asked for), and no Session projection (the result lives on the tool result; a projection key belongs with the research-workbench card that would fold it, which does not exist yet).

## Alternatives considered

- **Reuse `fast-xml-parser` as `dsh-tool-gbd` does.** The package was wired without a dependency-install step (the plan assigns the lockfile row to the architect), so the article response is read by a targeted field reader retaining exactly `PMID`, `ArticleTitle`, and `AbstractText` under configured bounds — zero new runtime dependencies, at the price of full XML coverage (CDATA and exotic encodings read as literal text, never as a crash).
- **Retry temporary PubMed failures once, like `dsh-tool-gbd`.** Rejected for this slice: retry doubles the request ceiling per route and hides a transient outage inside a verdict whose whole point is traceability; the model can re-call the tool.
- **Parallel per-route requests.** Rejected: fourteen routes already issue twenty-eight sequential requests, and unauthenticated PubMed rate limits make parallelism a self-inflicted 429 source.
- **Sanitize the disease query the way `dsh-tool-gbd`'s `quoteTopic` does.** Rejected: the expansion form's quotes and `OR` operators are the caller's composition and must reach PubMed intact; a malformed expression fails its route honestly instead of being silently rewritten.

## Consequences

The model gains the duplication-screening verdict with evidence anchors per route, and the red-line refusal is enforced at the tool boundary rather than by prompt discipline. The cost: sequential full-board calls take as long as the slowest route times, abstracts read for the geo-credential verdicts never enter the result (only PMIDs and counts do), and a transient PubMed blip surfaces as a failed route row that needs a re-call. Mounting into the four taolu presets and the registration surfaces (tsconfig paths, tool catalog, group README) are the architect's rows in the same plan, not this package.

## Testing

Fifty specs, all written before the implementation (the first run failed with both suites red on missing modules), all green; per-file 100% statements/branches/functions/lines on the package's sources. `tests/screening.spec.ts` stubs `ctx.web` and pins every rule arm (volume, geo_gse, direct/database literature, duplicate_check), the efetch count and character bounds, every failure code, the red-line acceptance and refusal, and caller cancellation; `tests/loader-composition.spec.ts` boots a package-owned `cordis.yml` through the vendored Loader with only the web seam stubbed, executes the breast-cancer × gbd call through the real registry, and pins the red-line refusal's durable error identity and disposal. No spec touches the network.
