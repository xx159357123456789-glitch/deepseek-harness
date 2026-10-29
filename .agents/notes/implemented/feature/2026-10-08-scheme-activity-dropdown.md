# Agent Note: The campaign field becomes a Feishu-vocabulary dropdown

Status: implemented

English | [中文](2026-10-08-scheme-activity-dropdown.zh.md)

## Problem

[2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.md) gave the scheme-design form's 活动套路 field a single switch whose whole vocabulary was the 14-day delivery group. On acceptance the owner found the field too narrow: the Feishu scheme library's 活动套路 column defines the real campaign set, and the field should offer all of it as dropdown options.

## Decision

The switch is replaced by a single-choice dropdown: a trigger button that names the current pick, over the shipped `Menu` primitive in single-select form (`selectedId`/`onSelect`, the `EnterBehaviorRow` precedent). The option list is the default row 全部活动 plus the 16 real campaigns of the Feishu 活动套路 field definition — its 18 options minus the 是/否 dirty values, snapshotted at `.artifacts/scheme-ui-mockup/taolu-vocab.json`. `SCHEME_ACTIVITIES` in `scheme-catalog.ts` pins the vocabulary with a stable English `id` per campaign; each `name` is the field's own wording rendered verbatim, the same treatment a `level1` directory name gets, so the names enter no locale dictionary.

### The mapping stays honest

The owner pinned the mapping rule: only 极速交付-14DAY maps onto the archived library, as the `14DAY` level1 group's 13 templates. Every other campaign matches zero templates on purpose — the catalog carries no per-template activity tags yet — and the form says so with one line under the dropdown (该活动暂无已录入模板) while the count reads zero and the pick verb stays disabled. The alternative, guessing mappings from file names, would invent facts the archive does not carry. The follow-up scheme-library task (006) brings explicit activity tags, after which every campaign in the vocabulary can honestly match.

### Two facets, not one

`SchemeCatalogEntry` keeps `express` — the delivery-group flag the card's 14 天交付 tag reads — and gains `activity: 'express-14day' | null`, the campaign the template belongs to. The two coincide today only because the one mapped campaign is the one delivery group; they answer different questions and stay separate fields. `matchSchemeEntries` trades its `expressOnly: boolean` option for `activity: string | undefined`: `undefined` filters nothing, a mapped id keeps its group, and any other id matches nothing.

## Alternatives considered

**A hardcoded short list of campaigns.** Rejected by the owner's own framing: the pain was that the field offered too little, and a hand-picked few would drift from the Feishu field definition the moment it is edited.

**Derive campaign membership from file names.** Rejected as fabrication: no template name states 618 or a member day, so every derived mapping would be a guess presented as a fact.

**Translating the campaign names.** Rejected by precedent: the catalog already renders `level1` directory names verbatim, and a campaign name is the same kind of source data, not interface copy.

## Consequences

The dropdown's 17 rows are fixed by the snapshot until the vocabulary is refreshed from Feishu; the ids are the stable keys, so a refresh edits one constant. The `Menu` list takes no accessible name of its own (the primitive exposes none); the trigger button's localized `aria-label` and `aria-haspopup`/`aria-expanded` carry the control's name instead.

## Testing

`tests/scheme-catalog.client.spec.ts` snapshots the 16 id/name pairs in field order, pins the activity facet on the shipped 46 entries (13 in `express-14day`, 33 with none), and covers the matching: the 14DAY campaign keeping its 13 shipped templates, unmapped campaigns matching zero even stacked on a module pick, no pick filtering nothing, and the query composing on top. `tests/scheme-workspace.client.spec.tsx` walks the dropdown: the default 全部活动 with the whole library counted, the 17 verbatim rows behind the trigger, the 14DAY pick recounting to 13, the empty notice with the disabled verb for 618 and the recovery on picking 全部活动 back, and the Chinese-dictionary preview walk picking 极速交付-14DAY by its verbatim name.
