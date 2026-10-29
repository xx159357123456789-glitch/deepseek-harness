# Agent Note: Verdict lines in the research report — a text contract, envelope unchanged

Status: implemented

English | [中文](2026-10-14-research-report-verdict.zh.md)

## Problem

A full-library research round closed as a status report: each library entry carried a four-state status, an evidence count, and a free-text summary, so the round answered "which libraries ran" but not the two questions a presales reader asks next — has this route been done before (查重), and what is the recommendation (建议). The business working draft `architect/specs/research-business-logic.md` defines the target per-library line as feasibility + duplication screening + recommendation + evidence anchors, fed by a judgement layer (research-rules, topic-recommendation, product-matching) whose tool wiring lands separately under `architect/plans/JUDGE-WIRE-001.json`. The report format had to settle first, and settling it could not break the persisted envelope the client session card renders and reconciles against the turn's tool events.

## Decision

The verdict format ships as a text contract in two homes, and the report envelope ships unchanged — deliberately.

### The skill owns the orchestration

`assets/taolu/skills/full-library-research.md` (and its session-side copy under `.agents/skills/`) rewrites the round as a three-layer funnel: per-library feasibility through the existing roster tools; a judgement layer — `taolu_route_screening` for per-route green/yellow/red duplication screening, `taolu_topic_recommendation` for the Top-3 route cards, `taolu_product_match` for the product recommendation — each conditional on the round's actual tool catalog and skipped with a `limitations` line when absent; then one fixed verdict line per successful library in `summary` (可行性：…。查重：…。建议：…。证据：…, with GSE/PMID/workbook-line/SHA-256 anchors and no anchorless claim); and one terminal `taolu_research_report` per round. The Top-3 route cards compress into the 1,000-character `conclusion` as name + one-line differentiation reason + price/timeline per route; the full route card stays outside the envelope and belongs to the scheme-design step.

### The tool description restates the format at the last model-visible point

`packages/taolu/tool-research-report/src/tool.ts` carries the same verdict-line rule in the model-visible descriptions of the `summary` and `conclusion` parameters. The wire schema in `wire.ts` — field set, enums, character bounds, envelope ceiling — does not move, so the persisted envelope version, the client report card, and the event-versus-envelope reconciliation recorded in [the report-card note](2026-09-16-research-report-card.md) all keep their current behavior. `packages/taolu/tool-research-report/tests/skill.spec.ts` pins the skill's frontmatter, four-part structure, verdict template, and the judgement-tool catalog caveat, so the format cannot silently rot in either home.

## Alternatives considered

**Structured verdict fields in the envelope.** A per-library `verdict` object (feasibility / screening / recommendation / anchors) would be machine-checkable, but it moves the wire schema, the envelope version, the client card, and the reconciliation path in one change — four regression surfaces to carry a format the model can already be held to in prose. If the text contract proves too soft in real sessions, the structured form returns as a separate card.

**Skill file only.** The parameter descriptions are the last model-visible text before the report arguments are written, and a model that never loaded the skill still sees the catalog description; constraining the skill alone would cut the rule's reach in half.

**Block on JUDGE-WIRE-001.** The judgement tools were not wired when this landed; the skill treats their absence as an explicit recordable state — the segment reads 未执行（工具未接入） and `limitations` says why — so the format did not need to wait for the wiring.

## Consequences

A successful library entry now carries a verdict line whose every claim holds an evidence anchor, and a green/yellow/red filled from memory while the screening tool is absent violates the written contract. Reports submitted before the judgement tools land are honest by construction: the affected segments read 未执行（工具未接入） and the gap appears in `limitations`.

The format is convention, not validation: a `summary` that ignores the template still passes the schema. Enforcement rests on the two model-visible texts, on the skill spec that pins them, and on the reconciliation the client already performs; schema-level enforcement belongs to the deferred structured-fields card.
