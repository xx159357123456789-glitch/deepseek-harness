# Agent Note: The scheme-design page becomes a guided three-step template flow

Status: implemented

English | [中文](2026-10-08-scheme-design-guided-template-flow.zh.md)

## Problem

The scheme-design page shipped by [2026-09-15-scheme-design-module](2026-09-15-scheme-design-module.md) was a two-pane read-only library: every archived template listed under its top-level directory on the left, the picked template's markers on the right. Asked for a UI rendering pass, the owner ruled that plain beautification was not the need — the page had to work the way presales actually picks a scheme: state the requirements first (disease, module combination, campaign, budget), pick one priced template out of the matching on-sale routines, then fill that template's content. The library view cannot express that flow, and the archive's own naming conventions (tiers, explicit prices, 14-day delivery markers) were carrying price and delivery facts the page never surfaced.

## Decision

Rewrite `SchemeWorkspace.tsx` as a three-step guided flow over the same 46-entry manifest, with every derivation in a new pure module, `scheme-catalog.ts`. The page keeps inputs local to the flow: no validation, no save, and no submission of typed values; the generation verb's current behavior is owned by [2026-10-14-scheme-generate-ui](2026-10-14-scheme-generate-ui.md).

### The three views

A requirements form takes the disease as free text, the routine family as a multi-select over exactly seven module chips (转录组, 单细胞, 网络药理学, 网络毒理学, 孟德尔随机化, FAERS数据库, 文献计量学 — the combination itself is the family), a single campaign switch that keeps only the 14DAY group, an optional name search, and an optional budget in W with one decimal. Its bottom bar counts the matches and opens the picker dialog only when a module is chosen and at least one template matches; zero matches disable the verb instead of drawing an empty page. The picker prices every card and badges it against the budget — under budget reads as headroom for more analysis, at budget as within it, over budget as not advised, and an over-budget card dims but stays pickable. Confirming a card opens the fill view: the identity card, the editable marker groups with the form's disease prefilled into `{{疾病}}`, the AI markers and the template metadata folded behind one-line summaries, and 重选模板 back to the picker with every requirement kept.

### The derivations are pure, and unparseable names throw

`scheme-catalog.ts` reads each manifest entry into a catalog facet: the module set (fixed per plain top-level directory; the 14DAY group reads the file name's keywords, with 网药 and 网毒 as the archive's own abbreviations), the tumour face (level2 first, then the file name, 非肿瘤 checked before 肿瘤), the tier label, the price, the delivery flag, the display title, and the pending-marker count. The pricing rules are the owner's: an explicit `X.Xw` in the file name wins, otherwise the `N+` tier prices at (N−0.2)w, and a 单细胞 or 双疾病 file name adds 1.0w; the two 14天文献计量学 entries keep their explicit prices and their `1档`/`2档` labels. All money arithmetic runs in integer tenths of a `w`. A file name the rules cannot read — no tier, an explicit price without its 档 label, an unknown top-level directory — throws naming the file, per the task's stop condition: no silent fallback. All 46 shipped entries parse; the spec asserts it entry by entry.

## Alternatives considered

**Restyle the two-pane library only.** The owner rejected a pure rendering pass ("只是简单的UI渲染优化则不是我的需求"); the confirmed mockup is a different information architecture, and shipping half of it would present neither.

**Hard-drop over-budget templates.** The owner's asymmetric budget rule keeps them visible with a 不建议 badge: a price above budget cannot be fixed by trimming analysis, but the reader still sees the option exists.

**Derive the data-feasibility gate now.** The gate between picking a template and filling it is deliberately empty this round — every template is presumed feasible and the UI shows no blocker — by the owner's ruling; the real disease-by-routine data-quality check is follow-up work.

## Consequences

The `SchemeGroup` type and the `level2` label keys retire with the two-pane layout; the tumour face survives as a catalog facet rather than rendered chrome. The `scheme.*` dictionary section is replaced wholesale in both dictionaries, and the picker cards carry no scores or journals because those were Feishu catalog fields, not manifest facts. The page's two standing invariants keep their tests: the generated manifest still matches `assets/scheme/manifest.json` entry by entry, and the whole flow still issues zero `fetch` calls behind zero forms.

## Testing

`tests/scheme-catalog.client.spec.ts` pins the pricing rules on the owner-checked entries (4+网药 = 3.8w, 3+单细胞 = 3.8w, 5+双疾病 = 5.8w, 10+转录组 = 9.8w, the explicit 2.8w/4.8w pair), the module derivation including the 网药/网毒 abbreviations, the exact-before-superset ordering with per-side tier ascending, the stacked filters, the budget verdicts, and the loud parse failures. `tests/scheme-workspace.client.spec.tsx` walks the three views in both dictionaries: chip toggling and recounting, the stacked search, the campaign switch, budget badges on real cards, the confirm gate, the carried disease, the folds, the re-pick round trip, and the manifest-consistency case and the zero-`fetch`, zero-form assertions are carried over unchanged. Both new source files sit at 100% statements, branches, functions, and lines under the v8 gate. Both new source files sit at 100% statements, branches, functions, and lines under the v8 gate.
