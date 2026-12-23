# Agent Note: GEO submission handoff to the right sidebar

Status: implemented

English | [中文](2026-11-02-geo-submit-to-right-sidebar.zh.md)

## Problem

The GEO dialog combined two long configuration forms with both run readers. Researchers had to keep the covering dialog open to inspect results, and the same controls consumed space beside the readings. The dataset table also allowed long disease, sequencing, and group text to wrap, making row comparison slow.

## Decision

The dialog contains only the accession and dataset-search forms. After either form passes its existing validation and reaches the Session composer, its submit callback closes the workbench and opens the `taolu-geo` right-sidebar tab in that order. Refused input and a busy composer do not trigger the handoff. The right tab reuses `GeoResearchPanel` with a results-only view over the same `taoluGeo` and `taoluGeoDatasets` projections; it registers no Session field, request path, or public service.

The existing table statistics and fixed columns remain. Fixed-width text cells use single-line ellipsis, and their `title` attributes retain complete text, including the group-truncation marker. Links stay visible and clickable. The [table presentation decision](2026-11-02-geo-dataset-table-presentation.md) continues to own the result columns and factual totals; the [GEO dataset research decision](../../proposed/feature/2026-09-16-taolu-geo-dataset-research.md) retains search and indexing ownership.

## Alternatives considered

**Keep forms and readings in the dialog.** This leaves the covering dialog open during result review and duplicates controls beside the data the researcher needs to compare.

**Open a second conversation or create a new result record.** The right tab is only a view type over existing Session projections. Another conversation or record would change the requested workflow and duplicate durable state.

**Wrap or truncate text without full-text access.** Wrapping defeats compact row comparison, while truncation without the complete `title` text would hide index evidence. Single-line cells preserve density without discarding the readable source text.

## Consequences

A valid submission leaves the configuration dialog immediately; it does not wait for the tool to settle. The right tab shows pending, interrupted, failed, no-match, and completed readings from the same records as before. Closing the dialog does not clear either projection. Long text requires a tooltip to read in full, and the table retains horizontal scrolling in a narrow panel.

## Testing

`pnpm exec vitest run packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx packages/client/ui-taolu-research/tests/geo-view.client.spec.ts packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx` passes with 3 files and 45 tests. Coverage includes both valid submission callbacks, refusal paths, results-only rendering, right-tab registration, and close-before-open composition. `pnpm exec tsc -b packages/client/ui-taolu-research/tsconfig.json --pretty false` exits 1 on the pre-existing `ui-primitives`, `src/client/index.ts`, `LearningWorkspace.tsx`, and `LessonPreview.tsx` errors without a GEO-specific error.
