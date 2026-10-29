# Agent Note: The scheme-design skill speaks generation — research-anchored materials, honest placeholders

Status: implemented

English | [中文](2026-10-14-scheme-generate-skill.zh.md)

## Problem

The `scheme-design` skill was written when the page it serves was read-only: the frontmatter and every section stated flatly that it does not generate schemes, does not export documents, and does not validate or save input values. Task SCHEME-GEN-001 (`architect/plans/SCHEME-GEN-001.json`) opens the generation path — the `taolu_scheme_generate` engine, the unlocked generate verb on the page, and the preset mounting are rows of the same task — so the old text would become false the moment the button works, telling the model there is no generation path while the tool catalog carries one. The flow also needs boundaries that only the skill's prose can carry for a model planning its turn: where AI material comes from (this session's research context), what happens when a material cannot be derived (an explicit 「待定——需人工补充」 placeholder, never a fabrication to keep the zero-residual gate green), which text the model may never write (prices, commitments, publication guarantees — template original text only), and what the product is (an internal review draft, never auto-sent). The full-library-research handoff — per-library verdict lines whose evidence anchors are the preferred source for AI materials — needed a written receiver.

## Decision

`assets/taolu/skills/scheme-design.md` is rewritten in full. The four-section shape stays (何时用 / 怎么做 / 绝不说什么 / 示例问句 with one out-of-bounds counterexample), and the read-only 怎么解读 section becomes an action-oriented 怎么做: pick a template from the generated manifest → collect every human-filled variable (the human owns their values; the model neither rewrites nor helpfully completes them) → generate AI materials segment by segment from the round's research context, with the research report's verdict-line evidence anchors (GSE / PMID / workbook name+line / snapshot SHA-256) as the preferred source and 「待定——需人工补充」 as the explicit placeholder for whatever cannot be derived → call `taolu_scheme_generate` once with `templateId` + `values` + `aiMaterials` → deliver the draft's on-disk path plus a faithful restatement of the self-check report, carrying the 「含待定项」 marker to the user verbatim when the report bears it. The tool reference carries the same catalog-presence caveat the research skills use for their terminal tool: a session whose catalog lacks `taolu_scheme_generate` is told the generation path is not connected this round, and pretending otherwise is listed under 绝不说什么.

The boundary section gains the generation-specific prohibitions from the plan's stop conditions and review findings: no fabricated prices, delivery commitments, or publication guarantees — such text enters a draft only verbatim from the template's original text or from a value the human filled; no auto-sending to customers — export ends at showing the on-disk path, and the draft is an internal review artifact; no claiming to have read comments, revisions, or headers — marker extraction and residual checking cover only the body `document.xml`, and `comments.xml` residue is a declared exemption in the self-check report, not content the model read; and no fabricating materials (PMIDs, GSE numbers, dataset ids) to turn the zero-residual gate green. The frontmatter `description` and `whenToUse` now name the generation scenarios and keep the three neighbors that own adjacent questions (scheme-qa-workflow, template-standardize, full-library-research).

The skill-tree README pair moves with it: the tree line drops the now-false 本轮不生成 and names the tool, and the hit map gains a generation row (research → scheme handoff) beside the existing template-facts row; `README.i18n.yaml` is re-recorded. The skill remains single-source under the mounted root — the exemption recorded in [the scheme-design module note](2026-09-15-scheme-design-module.md) is unchanged, and no `.agents/skills/` derivative is created.

## Alternatives considered

**Wait for the engine, page, and mounting rows to land before rewriting the skill.** The rows of SCHEME-GEN-001 are verified together, and the catalog-presence caveat — the pattern [the verdict-format note](2026-10-14-research-report-verdict.md) used to ship a format before its judgement tools were wired — keeps the text honest in both states: with the tool absent the skill says the path is not connected; with it mounted the flow reads as written.

**Split generation into a second skill.** The read scenarios and the generation flow share the page, the manifest, and the three marker groups; two skills would duplicate the template-facts contract and force routing to choose between near-identical descriptions for what is one user journey.

**Let the tool's parameter descriptions carry every generation boundary.** The verdict-line precedent assigns the skill the orchestration contract and the tool description the restatement at the last model-visible point; boundaries living only in the skill miss a model that never loads it, and boundaries living only in the tool reach that model too late to shape its plan.

## Consequences

A session that picks a template and supplies its human variables now has a written path from research evidence to a draft on disk, and every fabrication the plan's stop conditions name is prohibited in the same text the model loads for routing. Gaps surface honestly by construction: an underived material is a visible 「待定」 placeholder the self-check report counts and the reply must restate, and a missing tool is a stated limitation rather than a silent improvisation.

The 2026-09-15 note's page-level facts (disabled generate verb, no submission) and the guided-flow note's zero-fetch invariant are superseded by the page row of this same task and are that row's cross-linking duty; their skill-level facts — single source, no derivative copy, four-section shape — remain, and this rewrite keeps them. No test pins the skill's prose; the entry-composition spec asserts the catalog keeps publishing `scheme-design`, which the unchanged `name` preserves.

## Testing

Gates run for this change: `verify-agent-note-format`, `verify-md-links`, and `verify-translation-pairing` covering the README pair and this note's pair.
