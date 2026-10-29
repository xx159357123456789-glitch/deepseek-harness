# Agent Note: The scheme-design page's generation link

Status: implemented

English | [中文](2026-10-14-scheme-generate-ui.zh.md)

## Problem

The scheme-design page shipped by [2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.md) was a read-only template browser: the generation verb was drawn disabled, and the marker values never left the page's local state. Task SCHEME-GEN-001 (user-approved 2026-10-14) opens real generation: an engine package (`taolu_scheme_generate`) fills one archived template into a `.docx` draft and writes it to disk. The page has to let a reader trigger that pass and see what came back — without ever calling a tool itself, because DEC-008 keeps one execution path: typed input and panel shortcuts alike go through the current Session, and only the agent calls tools.

## Decision

`SchemeWorkspace.tsx` gains the generation link, split the way `QaWorkspace.tsx` splits: a new `SchemeResearchPanel` owns the framework reads (`useSession` liveness, `useInput`/`inputActions` for the composer, `useProjection('taoluScheme')` for the run), and the workspace stays a pure function of handed props.

The 生成方案 verb is live once a template is picked, and refuses — with the composer's busy reason stated — while the composer holds the user's own draft or attachments (`composerIsFree`, the standing gate of the sibling pages). Its click composes one session message through `composeSchemeRequest` (new `scheme-view.ts`) and submits it via `inputActions.setDraft` + `submit`: the template id, every human-filled value verbatim (empty ones listed, not dropped), the AI slot names with the instruction to draft them from the session's research context, and the boundary line that prices, delivery, and publication promises come from the template's own words alone while a material the context cannot ground is left empty for the engine's 待定 placeholder. The request text is the fixed-Chinese skill contract, identical under both dictionaries (the geo/cohort/phenotype precedent).

A status block below the verb reads the latest run of the `taoluScheme` projection through `schemeGenerationViewOf`: 尚未生成 while the session carries no record, 生成中 while a call is in flight (已中断 once the Session halted without a result), the durable error code and message on failure, and on completion the artifact's on-disk path with a copy verb (`writeClipboard`, feedback keyed to the copied path) plus the self-check summary — body zero-residue, filled-slot count, the 待定 pending slots by name, and the comment-layer residue note. Export stops at copying the path; the card states that in-browser download and preview are follow-up work.

The projection types mirror the engine package's `types`/`wire` field for field: `TaoluSchemeStatus` is `generated` / `generated_with_pending` / `failed` / `cancelled` / `running` — a draft carrying the 待定 placeholder settles as `generated_with_pending`, a successful state of its own, never a failure — and the result carries `outputPath`, the numeric `filledSlots`, `pendingSlots`, `hasPending`, and the `report` with its four gates and `commentsResidue`. They are restated in `scheme-view.ts` with a local `SessionProjectionMap` merge of the `taoluScheme` key rather than imported, because the registration surface that would let this package reference the engine (the root tsconfig `paths` table) belongs to the architect's mounting row (SCHEME-GEN-001 E4), and this package must compile before it lands. When the import opens, the local block retires in favor of `import type {} from '@deepseek-ai/dsh-tool-scheme-generate/types'`: the two merges declare the same key, so carrying both is a deliberate compile error rather than a silent fork.

## Alternatives considered

**A page-owned tool channel (Remote call or Host service).** Rejected by DEC-008: the composer message is the only execution path, so run identity, cancellation, and model-visible output stay with the Session.

**Browser download or in-page preview of the draft.** Deferred by the plan to a follow-up card; this round's export goes as far as copying the on-disk path, and the card says so instead of offering a control it cannot honour.

**Importing the engine's types directly instead of the interim mirror.** The engine package landed in this workspace while this page was being built, but the import is still not this row's to make: the root `tsconfig.base.json` `paths` entry is the architect's registration surface (row E4), and `pnpm install` is out of bounds for the implementer. The mirror keeps the page compiling and tested today, and the double-merge compile error makes the eventual reconciliation unmissable.

**Holding the verb while a generation is in flight.** Not adopted: composer freeness is the one standing gate across the sibling pages, and the status block already shows the in-flight run.

## Consequences

The `scheme.generate.disabled` copy retires, and the lines that promised "nothing is submitted or generated" (`scheme.intro`, the two marker-group details, `scheme.ai.fold`, `module.schemeDesign.desc`) now state the real flow in both dictionaries. The composed message's wording is a contract with the scheme-design skill, which row E3 rewrites to expect it. Of the 2026-10-08 guided-flow note, the "the generation verb stays disabled" boundary is superseded by this note; the three-step flow itself stands unchanged. The marker values still live in the page's local state until the verb is clicked — nothing persists them.

## Testing

`tests/scheme-view.client.spec.ts` pins `composeSchemeRequest` (tool name, template line, verbatim values including the empty ones, AI slot names, the boundary line, the explicit empty groups, and the identical string under both dictionaries), `schemeGenerationViewOf` (empty, running vs interrupted by Session liveness, failed with its durable code and message, cancelled, the `RESULT_UNREADABLE` reading of a resultless settlement, and `generated` vs `generated_with_pending` completions), and `schemeZeroResidueFree` (gate ok, gate failed, gate absent). `tests/scheme-workspace.client.spec.tsx` walks the verb's gate (live after a pick, refused with the busy reason while the composer is occupied, absent from the form view), asserts the click's composed request content and that no fetch rides along, renders the status block's five states, and covers the copy verb's success, refusal, and path-keyed feedback; the panel cases prove the submission is the composer path's own `setDraft` + `submit`. Red-first: the new cases failed against the pre-change page (17 failures across the two files), and went green with the implementation. `verify-client-ui-i18n` passes.
