# Agent Note: GBD result cards in the transcript

Status: implemented

English | [中文](2026-09-14-gbd-result-card-in-transcript.zh.md)

## Problem

The right column presented both the GBD run's configuration and its result: the stage conclusion, the limits, the evidence roster, and the query record. A run that settled therefore produced two surfaces with the same facts — the panel, which belongs to the module whose page is open, and the conversation, which holds the Session's own transcript. The panel's reading was also the only one a reader could revisit, and it was the wrong one: the module page is a viewing decision that the left navigator can change or close, so a settled run's record could disappear from the screen while the conversation that produced it stayed.

The projection the panel read could not be the card's source. `taoluGbd` folds one `latest` run, and a tracked earlier result that is not `latest` only advances a settled count — the projection keeps a later run's conclusion in place of the earlier run's. A card built from it would show the newest conclusion under an older call's identity, and that is exactly the failure the transcript must not have: the transcript is the durable, per-call account.

## Decision

A settled GBD call renders its result as a card in the conversation, and the right column becomes the run's input surface: the controls, and one block stating the run in flight or how the last one settled. The card's dialog presents the whole record.

### The card reads its own call's metadata

`gbdResultOf` derives a reading from the settled tool block alone: `isError`, the durable `error` identity, the block's `meta`, and the paired `call` head the conversation fold backfilled. The durable `tool/result.meta` payload is the record the Host wrote for that call, so a card keeps its own conclusion no matter how many later runs settle, and a card rebuilt from a replayed log reads the same payload. The derivation narrows the payload structurally, field by field, and refuses a payload it cannot read in full rather than presenting part of one: a foreign tool, a version this build does not know, a malformed list, or a field of the wrong type all read as one unreadable result.

The paired call head is what names the request. `call` is `null` when the window cut the `tool/call` out, and the card then says the topic is unavailable rather than rendering an empty topic line.

### Failure is read by the durable identity, in one order

`isError` decides first:

- `isError` with no `error` identity presents `TOOL_FAILED`. This is the dominant GBD failure path, and it is not a fallback for a missing field: `TaoluGbdError` extends `Error`, so the registry attaches no `errorInfo`, `toolErrorResult` carries no `info`, and the loop writes the result event with the `error` field omitted. The Host fold's `gbdStatusFromFailure(undefined)` names the same code.
- `isError` with `ABORTED`, `ABORTED_BEFORE_DISPATCH`, or `CANCELLED` presents a cancellation.
- `isError` with the code `interrupted` presents a stop. The conversation fold synthesizes that result for a call whose Session closed before its result landed, and the code is the only thing distinguishing it from a failure.
- `isError` with any other code presents that code verbatim.
- A successful result with a readable envelope presents the record; one with an unreadable envelope presents `RESULT_UNREADABLE`.

One asymmetry reaches the product: cancellation the tool observed itself has no identity, so a cancelled run may read as `TOOL_FAILED` on the card. The card states what the log carries and invents no code of its own.

### The projection-to-view surface retired

`gbd-view.ts` keeps the presented-status vocabulary — the label of every presented status, the one-line meaning of the statuses a label cannot explain, and the derivation of a pending call in a Session that stopped. It loses `GbdView`, `gbdViewOf`, `GbdConclusion`, `conclusionOf`, `limitationsOf`, `isPresentedStatus`, and `READING_SCOPE_KEYS`: a card cannot build a view from `meta`, it derives its own reading, and nothing else consumed them. `presentedStatusOf` stays because it is the only place a durable `running` becomes `interrupted`: the durable status can never be `interrupted` and the projection's `latest` is typed as the presented run, so the reading exists in the client or nowhere.

### Cross-package literals are pinned by the Host, not restated

`gbd-result.ts` mirrors four Host facts the browser half cannot import: `TOOL_NAME`, `META_VERSION`, `TOOL_FAILED`, and `RESULT_UNREADABLE`. A client package may not reach Host source at runtime, and adding exports to `@deepseek-ai/dsh-tool-gbd` for a reader's convenience would tie the Host package's public surface to a presentation detail.

The parity is behavioral rather than textual. `tests/gbd-result.client.spec.ts` imports the Host fold through the package's `./src/*` subpath, folds scripted `tool/call` and `tool/result` events, and compares the fold's own output with this reader's: the code the fold reports for a failure with no identity is the code the card presents, the code it reports for an unreadable envelope is the code the card presents, the fold's status for the abort codes equals the status the card presents, and the envelope the Host producer writes is accepted by `META_VERSION`. A Host-side rename fails that spec instead of shipping a client that misreads every result. The spec lives in the client lane and imports only types at the module's boundary, so no Host runtime code enters the browser half.

### The dialog

`GbdResultDialog` wraps the shipped `Modal` primitive, which portals to `document.body` and dismisses on Escape, a mask click, and its close control. The open state is the row's local `useState`: no store, no new slot, no new session event, because nothing outside the row needs to know whether one card's dialog is showing. `title` and `closeLabel` come from the dictionary, and the same reading the card shows is the reading the dialog presents.

## Alternatives considered

**Read the `taoluGbd` projection.** The projection keeps one `latest` run and overwrites a superseded one, so a historical card would present a later run's conclusion. Reading it was the defect this change removes.

**Add a projection field for history.** A per-call history in the projection duplicates the session log, gives the panel a second authority for the same facts, and would still need the panel to know which card belongs to which call — which is exactly what the transcript record already carries.

**Build the fully-presented card model on the Host and ship it in `meta`.** The card's text is localized and its labels are copy keys; `meta` is a durable payload read by every build, and a client that could not read a payload written for a different copy revision would report an unreadable result for a perfectly good run.

**Keep the result in the panel and link from the card.** Two surfaces for one record, and the panel's copy would have to be checked against the card's for every field. The information architecture the product asked for is a separation of input from output, not a second copy.

**Extend a shipped tool-row primitive with the card.** No primitive in `ui-primitives` renders a record card, and promoting one would put this product's record vocabulary into the shared catalog. The card composes existing primitives — `StatusDot` for the status glyph, `Modal` for the dialog — and owns only its layout.

**State the failure code from the model-facing result text.** The result text is prose written for the model; a client that parsed it would derive a code from prose rather than from the durable identity the log recorded.

## Consequences

The record is durable and per-call: a card follows its own call through replay, through later runs, and through the panel being closed. The transcript is where a reader already is, so a settled run no longer needs the module page open to be read.

The right column no longer shows a result at all. A reader who wants the record from the panel has to open the conversation, and the block says so in prose rather than offering a link: no seat reachable from a page occupant addresses a transcript anchor, and inventing one is a framework extension point this slice does not open.

Two costs are recorded rather than hidden. A cancelled run may read as `TOOL_FAILED`, because the tool's own cancellation reaches the log without an error identity; the card states the code the log carries and does not guess. The dialog does not return focus to the card that opened it: the shipped `Modal` has no focus trap and no focus return, and adding either changes the shared primitive that every dialog in the composition uses. That gap is recorded in the package README's known limitations and is the reason the dialog reuses the primitive rather than wrapping it in a second focus manager.

## Testing

`tests/gbd-result.client.spec.ts` covers every arm of the derivation, every refusal the narrowing can make, the call the window dropped, and the superseded-run case that motivates reading the block rather than the projection. `tests/gbd-result-dialog.client.spec.tsx` covers every conclusion branch, the empty and non-empty limits, the evidence groups, the query record with its warnings, and the three ways the primitive dismisses. `tests/gbd-tool-row.client.spec.tsx` pins the accessibility contract — one live region for the progress line, the card outside it, no live region inside the card — and the card's two verbs. `tests/taolu-research-panel.client.spec.tsx` asserts that the column presents no conclusion, limits, evidence, or artifacts, that the freed block states the run in flight or the last run's status, and that the block renders no control.
