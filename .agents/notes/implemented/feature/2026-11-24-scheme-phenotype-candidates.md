# Agent Note: Scheme-form phenotype candidates from the dedup snapshot

Status: implemented

## Problem

The scheme-design form's 表型 slot was hand-filled only. The project already ships a phenotype-recommendation module whose dedup snapshot, exclusion rules, and skill pipeline answer exactly this question, but the form had no path to them, so every conversation re-typed phenotypes the snapshot had already screened.

## Decision

The 表型 row of `SchemeFormPage` carries its own ✦ AI 生成 verb that opens `SchemePhenotypeDialog` over the generated dedup manifest — no request leaves the page. The verb gates on the form's disease value (`疾病`, falling back to the `肿瘤` slot a tumor template names instead) and states why while gated.

The candidate list is the phenotype module's own `screenPhenotypes` verbatim, so the form's dialog can never present a candidate set that module would not. `screenSchemePhenotypeSheet` walks the same matched disease columns a second time to count what the two exclusion rules removed — done-or-forbidden first, tumor-direction mismatch second, matching the module's filter order — because the module's exported screening states no exclusion counts.

The per-candidate 查重核实 verb keeps the shipped interaction shape (disable for an in-flight phase, then settle) but settles from the screening data with an explicit 待核实 annotation: the phenotype-recommendation skill answers in the owning Session's conversation, not back into the dialog, and the await inside the verb is where a real skill call would land.

The fill-back writes the composed selection — one name verbatim, an intersection of several as `A 合并 B（组合表型）`, a union as `A；B` — through the row editor's own persist path. All copy, including the fill joiners, is locale-owned under the `schemePheno.*` keys.

## Alternatives considered

**A Host endpoint for candidates.** Rejected: the manifest is already a client-package import; an endpoint would add a round trip and a second authority over the same file.

**Screening written from scratch inside the dialog.** Rejected as duplication: importing `screenPhenotypes` pins the candidate set and its display order to the module's own.

**Submitting a session request per 查重核实 press.** Rejected for v1: the skill's answer returns to the conversation, not the dialog, and each press would consume the composer. The verb's settle seam keeps the interaction shape the skill call needs.

## Consequences

The dialog's statistics line cannot split 已做 from 禁推, because the generator folds a √, a registration number, and the forbidden 0 into one `doneAt`; the line reports the two merged. The snapshot carries no MedDRA system-organ class, so the rows show the grade and the tumor-only mark rather than a fabricated SOC. The form-wiring spec cases screen the two manifest families `scheme-catalog.ts` cannot yet price (MIMIC, 多组学) out of the in-memory manifest, and that filter becomes a no-op — and should be removed — when the catalog learns them.
