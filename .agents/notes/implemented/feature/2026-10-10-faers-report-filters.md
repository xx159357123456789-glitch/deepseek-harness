# Agent Note: FAERS drug-mode prechecks accept population filters

Status: implemented

English | [中文](2026-10-10-faers-report-filters.zh.md)

## Problem

The upstream analysis workbench's drug card owes its value to seven population filters (sex, age band, reporting years, reporter countries, routes, dose forms, indication); `taolu_faers_signal_precheck` accepted a keyword alone, so the presales page could not ask "ibuprofen, female, oral, 2023" — the question the filters exist for.

## Decision

**Optional `filters` on `drug` mode, with the constant-text rule intact.** The tool schema gains one optional object; the three drug-mode statements gain their seven predicates as one shared clause in which every predicate is gated by its own parameter being non-NULL (`$n IS NULL OR …`), so statement text stays a compile-time constant. Array filters travel as one bound JSON document each, expanded server-side by `json_array_elements_text`; the wire client learned the null bind (length −1) that sentinel values require. `disease` and `reaction` keep their single-keyword read — filters there fail loudly with `INVALID_INPUT` — and gateway mode refuses a filtered call rather than silently dropping it, because the route accepts a keyword alone. The result record is unchanged (filters narrow the counted population; they are not result data); the run's durable input echo carries the validated filters so the page can restate them, with no `metaVersion` bump.

The age band keeps the upstream rule that a non-numeric `age_in_years` drops the report once an age filter is set. The sex values are the source's measured `Female`/`Male` — not the upstream UI's `M`/`F`, which matched nothing on this data.

## Consequences

Measured against the deployment source (PostgreSQL 17.10): unfiltered ibuprofen stays at the 206,389-report baseline; `sex: Female` narrows to 119,166; adding `routes: [oral]` and `years: [2023]` narrows to 2,308 — monotone, each filter observably active. A filtered call runs in about two minutes, inside the 300 s bound.

A hazard the real source caught that the suites could not: an earlier draft derived the filtered facet statements from the unfiltered ones with `String.replace`, and the clause's `$'` sequence (the regex literal `'^[0-9]+$'`) is replacement-string syntax that spliced text into a garbage statement. The filtered statements are now written out as their own constants.

## Testing

`tests/filters.spec.ts` pins validation (drug-only, inverted band, over-bound arrays, foreign keys) and the plans (sentinel binds, JSON arrays, escaped keyword); `postgres-client.spec.ts` gains the null-bind frame case; the acceptance probe ran the real tool entry against the real database. `verify-tool-catalog` stays red for an unrelated reason: the in-flight `tool-nhanes-dictionary` package is not yet in the generator's manifest, so the catalog's FAERS section refreshes on the next regeneration, not here.
