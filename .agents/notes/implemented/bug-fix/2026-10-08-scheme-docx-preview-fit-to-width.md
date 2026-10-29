# Agent Note: The docx preview scales to its column's width

Status: implemented

English | [中文](2026-10-08-scheme-docx-preview-fit-to-width.zh.md)

## Problem

[The docx-native preview](../feature/2026-10-08-scheme-picker-docx-native-preview.md) renders the candidate's original `.docx`, but the acceptance screenshots showed the render clipped: docx-preview lays each page out at Word's natural page width — the archive's templates carry `w:pgSz w:w="11906"` (A4, about 794px at 96dpi) — while the dialog's preview column is about 380px wide, and the library centers the page inside its wrapper, so both page edges were cut outside the column. The screenshots also showed a full-width gray band above the first page.

## Decision

**Fit-to-width scaling.** After each render pass, `CandidateDocument` measures the rendered document (the host's `scrollWidth`, the unscaled page geometry — a transform changes no layout) against the host's `clientWidth` and applies `transform: scale(columnWidth / documentWidth)` with `transform-origin: top left`. The host's box height is then set explicitly to `documentHeight × scale`, because the transform alone would leave the unscaled layout height in place and the column would scroll through a huge blank tail. A `ResizeObserver` on the host re-fits when the dialog's column resizes (jsdom ships none; the specs stub it on `globalThis`, and production code takes no capability branch). A re-pick resets the fit and disconnects the observer with the pass. The scale is capped at 1.5: enlarging a rendered page past that reads blurry without making more of the document legible. A render that measures zero — an interrupted pass, a host with no layout — keeps the natural layout instead.

### The gray band is the library's desk chrome, not document content

Unzipping the reported template (`14DAY/3+肿瘤转录组+AlphaFold 3方案-14DAY.docx`): its `document.xml` carries zero `w:shd`, no header or footer references, and no images (`word/media/` does not exist), so nothing in the document draws a gray band. The band is docx-preview's injected default style `.docx-wrapper { background: gray; padding: 30px }` — the desk the library paints pages on. The call site can and does evade it: `renderAsync(..., { inWrapper: false })` skips the wrapper element entirely, which also makes the width measurement read the pages themselves rather than a centering wrapper whose left-side overflow `scrollWidth` never sees.

## Alternatives considered

**A horizontal scrollbar on the column.** The smallest change, and the one the plan rejected: it hands the reading cost to the presales reader, who would drag every page sideways.

**Scale inside the wrapper (keep the gray desk).** Measuring against the wrapper is unreliable — it centers the page, and a flex container's left-side overflow never enters `scrollWidth`; it also keeps the band.

**Override `.docx-wrapper` with CSS (transparent background, start-aligned).** It hides the band but keeps a wrapper whose box is the column width, so the page geometry still needs measurement the wrapper cannot provide; `inWrapper: false` deletes the wrapper and both problems at once.

## Consequences

The preview shows the whole page at any dialog width, follows the dialog when it resizes, and scrolls vertically by the scaled height. The library's page box-shadow rode the wrapper's child selector and is gone with it; pages sit directly on the column's background. [The docx-native note](../feature/2026-10-08-scheme-picker-docx-native-preview.md) stands for everything it decided — the render route, the static asset tree, the fetch boundary; the fit and the wrapper option join it.

## Testing

`tests/scheme-workspace.client.spec.tsx` stubs `ResizeObserver` on `globalThis` for every case and, in the fit cases, pins the measured page and column sizes on the host div from inside the render stub: the scale value and the recovered height on the host's inline style, the `{ inWrapper: false }` option, a refit through the observed callback including the 1.5 cap, the reset at re-pick before the new render settles, and the unscaled natural layout when either measurement reads zero.
