# Agent Note: FAERS facet queries group by the uppercase label

Status: implemented

English | [中文](2026-10-10-faers-facet-case-normalization.zh.md)

## Problem

On the production instance, `disease` mode failed every common keyword with `INVALID_RESULT: FAERS indication buckets are duplicated`. The raw FAERS columns are free text carrying case variants of one term — "Breast cancer" (114,214 reports) and "BREAST CANCER" (25,190) are separate rows — so grouping by the raw text handed the record validator duplicate labels under its case-insensitive uniqueness rule. The upstream workbench grouped by `UPPER(...)`; the port dropped it. `reaction` mode shared the exposure through raw drug names.

## Decision

All four facet statements — indication, drug-by-PT, and the PT/SOC pair including their filtered variants — now select and group by `UPPER(...)` of the label column, so variants merge into one bucket whose count is the sum. This is the upstream grouping restored, and it costs nothing downstream: the label uniqueness validator stays as it is.

## Consequences

Measured on the deployment source: `Breast cancer` settles with 33 indication buckets, the top one `BREAST CANCER` at 139,404 — exactly the sum of the two case variants; `Hypertension` and `headache` (reaction mode) settle too. Facet labels present in uppercase from now on, matching the upstream tables.

## Testing

`filters.spec.ts` pins `GROUP BY UPPER(` in every facet statement; `sql.spec.ts`'s byte-stable pin carries the new texts verbatim; the acceptance probe ran all three modes against the real database.
