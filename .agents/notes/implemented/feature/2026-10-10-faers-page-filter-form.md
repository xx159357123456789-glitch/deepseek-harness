# Agent Note: The FAERS page exposes the seven population filters in drug mode

Status: implemented

English | [中文](2026-10-10-faers-page-filter-form.zh.md)

## Problem

[The tool learned the drug-mode filters](2026-10-10-faers-report-filters.md), but a capability with no page entry is not delivered: the FAERS page offered a mode selector and a keyword box, and nothing else.

## Decision

A collapsed-by-default "Advanced filters" area exists in `drug` mode only, carrying the seven dimensions as plain controls: a sex selector over the source's measured values (`Female`/`Male` — the upstream UI's `M`/`F` matched nothing on this data), the age band, four comma/semicolon-split list inputs (years, countries, routes, dose forms — split on punctuation only, because route and dose-form values contain spaces), and one indication keyword. A filtered submit embeds the filters as pretty-printed JSON in the tool contract's own shape with the same verbatim-passthrough instruction the MIMIC criteria carry, so the population counted is the population the user saw. Values persist while the user switches modes (draft semantics) but travel only with a drug-mode submit, matching the tool's refusal of filters elsewhere. The run record's input section restates the carried filters as a one-line per-dimension summary (`faersFiltersSummary`), read back from the durable call arguments — not from the result.

## Alternatives considered

**Distinct-value dropdowns fed by live queries** (the upstream workbench's filter modals). Rejected: the page talks to no endpoint of its own, and a values browser would be one.

**Free-text filters routed through the model's paraphrase.** Rejected for the reason the MIMIC builder exists: a filter the model rewrites is a different question.

## Consequences

The page's reachable precheck space now covers the upstream drug card's filter surface. Values typed wrong narrow toward zero rows rather than erroring — acceptable for a precheck, and the summary line makes the active population visible on the record.

## Testing

`tests/record-pages.client.spec.tsx` drives the drug-only visibility, the toggle, the list parsing, the inverted-age refusal, and the submitted message's verbatim `filters` JSON; `faersFiltersSummary` is pinned as a pure function.
