# Agent Note: TCGA availability mount with the confirmed privacy classification

Status: implemented

English | [中文](2026-10-14-tcga-mount.zh.md)

## Problem

The `taolu_tcga_availability` package shipped the migrated TCGA clinical file-level availability tool, but no entry preset mounted it, so the research roster's tcga row stayed "not executed (not connected)". Its privacy-classification statement still read "隐私分级尚未登记（REQ-PRESALES-006 待用户裁定）": REQ-W3-001 authorized patient-level row admission, yet authorization is not a classification, and frozen spec P14 requires the dataset's sensitivity to be recorded before the tool ships at scale. The `tcga` skill pinned the same unregistered wording in two places, so changing the statement without syncing the skill would make every tool result contradict the skill's own instructions.

## Decision

On 2026-10-14 the user ruled on REQ-PRESALES-006 and confirmed the classification wording verbatim: 「受限（患者级临床数据）——去标识化公开临床摘要（条码、出生/死亡天数、生命状态、用药名）；允许入库存储；工具与界面只出文件级元数据与聚合计数，患者级行不出界面、不进报告、不外发。」 `PRIVACY_CLASSIFICATION_STATEMENT` in `packages/taolu/tool-tcga/src/constants.ts` carries exactly this text. The authorization and privacy-classification statements remain two separate required fields, carried and rendered separately, never merged into one causal sentence.

The `tcga` skill restates the confirmed classification in both pinned places: the interpretation section describes what the two statements say, and the second never-say rule now forbids claiming that patient-level rows may leave the interface, a report, or the deployment, quoting the confirmed wording — 「患者级行不出界面、不进报告、不外发」. The "quote verbatim, never merge" discipline is unchanged. `skill.spec.ts` keeps three never-say assertions, with the second one's pinned substring following the new rule — the assertion's semantics were updated, not deleted — and `tool.spec.ts` pins the confirmed text verbatim in the golden run and in the model-facing render.

The same task mounts the tool in the four taolu-web entry presets (方案/售后/售前/运营) with the clinical data root injected from configuration, registers the bundle dependency, and records the classification in frozen spec P14; REQ-PRESALES-006 is closed by the user's ruling.

## Alternatives considered

**Mount the presets without recording a classification.** Rejected because P14 lists the classification record as an obligation attached to admitting patient-level rows, and mounting multiplies the usage surface; the obligation must close first.

**Merge the two statements into one "not returned because not authorized" sentence.** Rejected because the authorization (patient-level rows are admissible) and the classification (restricted data with a boundary on what leaves the interface) are independent facts; the constructor, the wire schema, and the specs each pin them as separate required values.

**Keep the "not yet registered" wording until a formal registry exists.** Rejected because the user's 2026-10-14 ruling is the decision REQ-PRESALES-006 was waiting for; the statement would otherwise keep denying a decision already made.

## Consequences

Every result now carries the confirmed restricted classification verbatim, and the model-facing text, the skill instructions, and the package READMEs agree. Persisted results written with the former wording still validate: the wire schema holds the statement as an opaque bounded string, so no migration is needed.

The generated tool catalog (`docs/tool-catalog*.md`, sourced from `scripts/gen-tool-catalog.ts`) still describes the classification as pending; regenerating it is a follow-up outside this change's ledger.
