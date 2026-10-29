# Agent Note: The MIMIC page builds the cohort definition the tool contract reads

Status: implemented

English | [中文](2026-10-09-mimic-structured-criteria-builder.zh.md)

## Problem

The MIMIC feasibility page shipped with one free-text criteria box while `taolu_mimic_cohort_feasibility` already declared a structured contract (coded diagnosis/procedure/comorbidity criteria with include/exclude, an age band, first-admission, and minimum admission hours). A Chinese sentence like "sepsis ICD-10 A41.9, age above 18" left the model to invent the `criteria` array, so a mistranslated code silently became a different cohort — the one input where a paraphrase is a wrong answer.

## Decision

**The page builds the contract value itself.** `MimicWorkspace.tsx` now hosts a structured builder: coded criteria are picked by disease name from `mimic-icd-manifest.generated.ts` or entered as custom codes (system selected, tokens split on commas/semicolons/whitespace, letters-digits-dots only), and the three scalar criteria ride their own controls in a fixed funnel order behind the coded ones. `composeMimicRequest` embeds the criteria as pretty-printed JSON in a message that instructs the model to pass it verbatim, so the model's only job is to call the tool, not to translate medicine into codes.

The picker's data is a build-time distillation of the deployment's own `icd_codes.json` — the same file the tool hashes into its provenance — by `scripts/gen-mimic-icd-manifest.ts`. The repository holds no copy of the source: the tool reads its knowledge base in place, and a committed duplicate would drift from the file a run actually hashed. The distillation measured two source quirks that the generator now handles explicitly: bare-integer codes (the no-dot ICD-9 form MIMIC-IV itself stores, `1514` for `151.4`) stringify losslessly, and entries with no usable code (including a stray test disease) are skipped — 36 diseases and 306 code entries survive from 42 raw entries.

The ICD list carries no system marker, so `system` is the letter heuristic — a code with a letter is ICD-10, an all digit-and-dot code is ICD-9 — matching the contract's mapping to `icd_version` 9/10; the tool additionally normalizes codes by stripping dots, so dotted and no-dot forms reach the same rows.

## Alternatives considered

**Keep free text and coach the model.** Rejected: the failure mode is invisible to the user and lands inside a count that decides feasibility.

**Copy the ICD list into the repository.** Rejected: it forks the tool's provenance source; the generator reads the deployment file and the committed module is pinned against measured counts instead.

**Page-side SQL or a direct query channel.** Rejected by the package's standing rule: the page's one verb is the Session composer's own input path.

## Consequences

The composed request's `criteria` JSON parses against the tool contract verbatim (the component specs assert exactly that); the 32-criterion and 128-codes ceilings are page-side copies of the Host's protocol constants, refusing early. When the deployment's ICD list changes, `pnpm exec tsx scripts/gen-mimic-icd-manifest.ts` regenerates the picker, and the spec's measured-count pins fail until the new counts are recorded — a deliberate stale-manifest alarm.

## Testing

`tests/record-pages.client.spec.tsx` drives the picker, the custom entry, the scalar controls, every refusal, and the submitted message's JSON against the contract shape; `scripts/gen-mimic-icd-manifest.client.spec.ts` pins the distiller's rules on an inline fixture (including the bare-integer case) and the committed module against the measured 36/306 counts.
