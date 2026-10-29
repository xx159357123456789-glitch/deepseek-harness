# Agent Note: A phenotype-recommendation module in the workbench

Status: implemented

English | [中文](2026-10-08-phenotype-recommendation-module.zh.md)

## Problem

The phenotype-recommendation capability — the selection methodology skill plus the phenotype dedup snapshot under `assets/taolu/phenotypes/` — had no product surface of its own. It was gated as part of the `qa` module because the scheme-answer pipeline loads it, so the workbench navigator had no entry for it, a session could not be scoped to phenotype selection alone, and the registry's own JSDoc recorded the opposite decision: the skill tree's `phenotype` branch was "a presentation axis, not a second gating axis".

## Decision

Register `phenotype` as the twelfth research module, move the skill's gating out of `qa`, and give the module a page of its own (see [2026-09-15-scheme-design-module](2026-09-15-scheme-design-module.md) for the registry's page-only module precedent).

### The registry row and the gating move

Both module tables gain the row after `qa`: the Host table carries `{ id: 'phenotype', label: '表型推荐', knowledgeSource: '表型查重快照（assets/taolu/phenotypes/）+ 飞书表型库正本', skills: ['phenotype-recommendation'], tools: [] }` and the Client registry carries the matching connected row in the `scheme` group. `TAOLU_SKILL_MODULES['phenotype-recommendation']` is now `'phenotype'`; `qa` keeps `phenotype-gene-source` and its four tools unchanged. The registry JSDoc that recorded the old product decision is rewritten: the skill tree's phenotype branch is now a gating axis.

### The behavior change this buys, stated plainly

A session scoped by `/modules` to everything behaves as before: every module selected renders no restriction section and every skill stays visible. A session scoped to `qa` without `phenotype` loses the phenotype-selection skill from the scheme-answer pipeline — that is the module scope working as designed, and both READMEs now say so instead of the old "gated as part of qa" sentence.

### The page is a screening workbench over a generated manifest

`PhenotypeWorkspace.tsx` reads a generated manifest (`phenotype-manifest.generated.ts`, written by `scripts/gen-phenotype-manifest.ts` from the dedup snapshot) and lists only positive candidates for the searched disease: a phenotype whose `doneAt` intersects the disease's columns — whether the mark is √, a registration number, or the banned 0 — is excluded, and a tumor-only phenotype is excluded when every matched column is a non-tumor direction. The manifest is a reduced projection of the snapshot (name, grade, tumor-only flag, non-empty disease columns), not a full browse of it, so the client bundle stays small and no Host endpoint exists. Rows carry the phenotype name alone, each with a selector — single-pick on the single sheet, multi-pick on the multi sheet, cleared on a sheet switch — and the filter bar's 核对 (n) verb submits the pinned Chinese request for the selected rows through the owning Session's composer input. At two or more selections a combine-mode tag travels with the request: 交集 (combined into one scheme phenotype, the default) or 并集 (independent candidates), and the phenotype-recommendation skill answers accordingly in the conversation (dedup verification plus a recommendation rationale; an intersection selection is answered as a combined phenotype with a combination section). The 一键调研 verb covers the whole candidate list as before. Copy routes through the locale dictionary; the glyph reuses `IconSparkle16`.

## Alternatives considered

**Move the gating without a page.** The registry refuses to list a module that owns no page — "not shipped yet" and "connected" are different facts — so a pageless module cannot appear in the navigator at all. Excluded by the registry's own rule.

**Ship the full snapshot-browsing workbench now.** Browsing the dedup snapshot needs either a Host endpoint or the snapshot bundled into the client, plus a sync story against the Feishu original. That is its own task; mixing it in would have tripled this change for no gating need.

**Keep the qa gating.** That was the shipped state and the user asked for the module to stand alone.

## Consequences

The workbench lists twelve modules under the palette's four headings, `scheme` now holds three rows (方案答疑, 表型推荐, 方案设计), and `taolu-phenotype` is the sixth page kind. `ModulePicker.tsx` needed no code change: its rows and groups are derived from the registry, which is why the palette picked the new module up without a patch. The skills README's hit-table row and its product-decision sentence moved with the change, keeping the documented authority and the gating table in agreement.

Both package READMEs and the skills README are bilingual pairs re-recorded in their `.i18n.yaml` files, alongside this note.

## Testing

`modules.spec.ts` pins the twelve-id order against the Client registry, the label against the Chinese dictionary, the new gating owner, the empty tools tuple, and the rewritten exact-equality render text for the `qa` row. `phenotype-workspace.client.spec.tsx` drives the screening function through synthetic manifests — done-mark exclusion (the banned 0 included), the tumor-direction rule, the tumor-only toggle, both sort orders — and pins the four submitted request texts verbatim (single-sheet check, multi-sheet check, intersection, union), the selection interactions (single-pick replacement, multi-pick accumulation, clearing on sheet switch, the selection bar's three states, the default intersection mode), the composer-busy refusal with the selectors still operable, and the Panel layer. `gen-phenotype-manifest.client.spec.ts` pins the manifest against the snapshot (golden rows, idempotence, null headers skipped, the multi sheet's grade-free entries). The palette, strip, panel, and browser-plugin specs carry the navigator verb and the twelve-element expectations. `pnpm vitest run packages/taolu/module-selection` is 51 passing and the phenotype workspace spec is 27 passing; `verify-translation-pairing` reports the touched pairs consistent.
