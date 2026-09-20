# Agent Note: A scheme-design module in the workbench

Status: implemented

English | [中文](2026-09-15-scheme-design-module.zh.md)

## Problem

The taolu workbench had ten registry modules and three pages, and every one of them either checked a research question against a Host capability or answered a question from the approved knowledge base. The product's own scheme archive — 46 `.docx` templates under `assets/scheme/templates`, each carrying `{{variable}}` names, brackets a scheme author fills in, and brackets left for AI-generated material — had no surface at all. A presales reader could not see which templates exist, which one fits a topic, or what a chosen template still needs.

Two candidate shapes were considered before this one. A `.agents/skills/`-style skill alone would have made the archive reachable to the model and invisible to the person reading a scheme. A generating page would have needed a model call, an export path, or a `.docx` writer, none of which exists in this increment.

The registry's own contract also did not describe what this change needed. `modules.ts` said a module is connected when it names a Host capability a session can call, and its group axis was documented as "the research direction" — 方案设计 is neither a capability nor a research direction.

## Decision

Add one registry row, one fifth group, one page, and one skill, and connect no generation path at all.

### `scheme-design` is connected as a standing page

`modules.ts` gains the row `{ id: 'scheme-design', availability: 'connected', group: 'design' }` and the availability contract is widened in the same change: connected now means "a Host capability a session can call, **or a standing page this workbench registers itself**". That is what `rowState` already wanted — it disables a row whose availability is not `connected` — and the widening is the honest description of why a page-only module may be openable. No third availability state is introduced, and nothing reads a Session, a projection, or a store to decide it.

### The group axis is presentation, not research direction

`TAOLU_MODULE_GROUPS` gains `'design'` at the end, `GROUP_LABEL_KEYS` gains `navigator.group.design` (方案设计 / Scheme design), and the axis JSDoc now says the axis names what a reader is looking for and is not limited to research directions. A fifth heading is the smaller change than a "presentation group" flag on one row: the palette already renders whatever `TAOLU_MODULE_GROUPS` holds, in that order.

### The palette's stale count comments are not part of this change

`ModulePicker.tsx` still carries comments saying "four directions" and "nine modules" in its file header and two block comments. They are inaccurate now, they are comments rather than behavior, and the file is large enough that touching it belongs in its own small change with its own reviewer attention. They are deferred deliberately rather than overlooked.

### The page reads a generated manifest and submits nothing

`SchemeWorkspace.tsx` renders `scheme-manifest.generated.ts`, which `scripts/gen-scheme-manifest.ts` writes from the templates themselves (it also writes `assets/scheme/manifest.json` for human review). The library is grouped by the manifest's own `level1` directory names, in manifest order; a template's `level2` (肿瘤 / 非肿瘤) is labelled from the dictionary. Picking a template seeds one empty value per `curlyVars` and `userMarkers` entry and renders one `Input` each; `aiMarkers` render read-only beside **AI 生成，本轮未接入**. The generation verb is drawn disabled with its reason stated. The page takes no submit verb, no projection, and no service: it composes no request, writes no draft, and reaches no endpoint.

### The skill is a single source under the mounted root

`assets/taolu/skills/scheme-design.md` carries the three frontmatter keys (`name: scheme-design`, `description`, `whenToUse`) and the four sections `geo.md` uses — when to use it, how to read it, what never to say, and example questions with one out-of-bounds counterexample. It is the only copy in the tree: `assets/taolu/skills/README.md` declares that directory the single source of record, and no `.agents/skills/` derivative exists. The four shipped entry presets already mount it through `TAOLU_SKILL_ROOT`, so the file is discovered without any new registration surface — no preset row, no launcher, no environment-variable change.

## Alternatives considered

**Ship only the skill.** The owner asked for the variable input surface, and a skill cannot show a reader the archive: the model-facing catalog renders a name and a description, not 46 templates and their markers.

**Write the page so it can generate, and gate the verb on a capability check.** There is no capability to check. A disabled verb whose reason is stated is a smaller and more honest surface than a control that would need a new Host tool, a model call, or a `.docx` writer.

**Put the skill under `.agents/skills/` as well.** The repository's session-side derivative convention would allow it, but the product's own README (rule 1 and rule 3) makes `assets/taolu/skills/` the single source, and a second copy would make "the archive's skill is one file" false. The four entry presets read the mounted root, so no derivative is needed for discovery.

**Translate the `level1` directory names.** They are the folder names the archive holds — `14DAY`, `单细胞`, `孟德尔+转录组`, `网络药理学`, `转录组` — and the template file names beside them are Chinese too. They are rendered as the data they are, while the two `level2` sub-groups the manifest carries get dictionary entries. A translated heading over untranslated file names would claim a naming the archive does not have.

## Consequences

The sidebar palette now lists ten modules under five headings, and 方案设计 opens a fourth page kind, `taolu-scheme`, whose type is registered beside the other three and whose body is registered under that type's own id. The page is the only workbench page that talks to no Session: it reads a build-time manifest and keeps typed values in its own state, so switching pages discards them and nothing validates, persists, or submits them.

`README.md` and `README.zh.md` moved with the change: the summary now names four pages, the palette section names five groups, the registrations paragraph reads twelve instead of ten, and three new limitations state that the page generates nothing, keeps no input, and lists only what the generated manifest carries.

The Agent Note and both READMEs are bilingual pairs recorded in their `.i18n.yaml` files.

## Testing

`tests/scheme-workspace.client.spec.tsx` renders the page with props fed directly. It pins the library against `assets/scheme/manifest.json`, the human-readable projection of the same read, entry by entry — id, `level1`, `level2`, digest, size, and all three marker arrays — so a drift between the two projections is a regeneration owed rather than a silent difference. It pins the five headings, the one row per template, the filter, the empty library state, and the picked template's three marker groups, including a template that carries variables and no AI marker. The one behavior that is not a render is counted: `fetch` sees no call while a reader types into a field, and the page holds no form and no enabled submit control. `gbd`'s tests are untouched.

`tests/module-picker.client.spec.tsx`, `tests/browser-plugin.client.spec.tsx`, and `tests/taolu-research-panel.client.spec.tsx` gained the fifth group, the tenth row, the fourth page type, the fourth body, and the fourth injected verb. The two existing navigation arrays were extended rather than loosened: the keyboard walk now visits four openable rows in registry order, and the wrap tests assert the new last row instead of the old one.

`packages/bundle/taolu-web/tests/entry-composition.spec.ts` gained one tree that names `TAOLU_SKILL_ROOT`. It boots the shipped product once, mounts each of the four entry presets on its own Session, and reads each preset's standing scope key through `agentPresets.standingKeyFor`: every one of the four catalogs publishes `scheme-design`, reaches its body through the same scoped lookup the `skill` tool performs, and also carries `geo`, which is what shows the assertion is about the new file rather than a root resolving to nothing.

The gates run for this change: `verify-client-ui-i18n` 0, client `tsc -b` 0, the package bundle built, `vitest run packages/client/ui-taolu-research` 0 with the new component at 100% statements, branches, functions, and lines per file, and `verify-translation-pairing` reporting the changed README pair and this note's pair consistent.
