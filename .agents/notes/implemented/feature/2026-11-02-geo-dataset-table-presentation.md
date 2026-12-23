# Agent Note: GEO dataset table presentation

Status: implemented

English | [中文](2026-11-02-geo-dataset-table-presentation.zh.md)

## Problem

The GEO dataset search presented each returned record as a separate card. Researchers comparing disease, species, tissue, sequencing method, and clinical fields had to scan different vertical positions from card to card. The layout also omitted registered sequencing technology even though the search result carried it. A presentation change needed to preserve the established search behavior and the index's limits.

## Decision

The result area presents a statistical overview followed by one semantic table. The overview counts terms with positive match counts, index matches, returned datasets, and index records read from `terms`, `totalMatched`, `datasets.length`, and `provenance.recordsRead`. Every returned dataset occupies one row with fixed columns for accession, disease, species, tissue, sequencing technology, sequencing type, clinical and prognosis flags, original group text, and external links. The table has a localized accessible name and scrolls horizontally inside its container so a narrow panel does not widen the page.

The existing term-hit report, three truncation disclosures, provenance, and index-boundary statement remain outside the table. Search inputs, model requests, tool results, and the `taoluGeoDatasets` projection are unchanged. Empty fields use the localized absence label. The interface invents no platform accession, sample count, elapsed time, or original corpus size; these facts are absent from the returned record. The [GEO dataset research decision](../../proposed/feature/2026-09-16-taolu-geo-dataset-research.md) retains ownership of search and indexing decisions.

## Alternatives considered

**Retain cards and adjust their spacing.** This does not align fields across records and leaves comparison dependent on scanning each card separately.

**Fill table columns with plausible study metadata.** The tool result does not carry a sample count, original corpus size, or processing duration. Displaying invented values would misrepresent the index and break the panel's evidence boundary.

**Derive additional statistics from related screens or preview values.** Those numbers describe neither this search result nor its provenance. The overview uses only fields on the current result.

## Consequences

Researchers can compare the registered fields row by row and open the same index-provided links. Long tables require horizontal scrolling in a narrow panel rather than compressing every column. Relevance scores and per-dataset matched terms remain available in the tool result but are not separate table columns; the existing term-hit report remains visible. Missing values stay explicit instead of becoming zeroes or guessed metadata.

## Testing

`pnpm exec vitest run packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx packages/client/ui-taolu-research/tests/geo-view.client.spec.ts` passes with 2 files and 39 tests. The component tests cover two datasets in one table, fixed headers, real row values, links, factual totals, truncation, no-match, and Chinese copy. `pnpm exec tsc -b packages/client/ui-taolu-research/tsconfig.json --pretty false` exits 1 on pre-existing errors in `ui-primitives/src/markdown/parse.ts`, `src/client/index.ts`, `LearningWorkspace.tsx`, and `LessonPreview.tsx`; it reports no error in the GEO table files.
