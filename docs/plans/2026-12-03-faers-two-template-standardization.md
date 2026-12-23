# Plan: Standardize two FAERS templates

## Goal
Create two standardized DOCX files from the user-provided FAERS documents for local review. Preserve original formatting outside approved green-highlighted spans. Add only the FAERS variable entries needed to represent distinct meanings. Do not upload or change the Bitable table in this task.

## User decisions
- For the single-drug safety template, unify study-drug mentions and distinguish generic and trade names. Correct the drug-name role mapping: belimumab is the generic name and Benlysta is the trade name.
- For the multi-drug comparison template, each run targets one SOC. The future form must support a drug list with two or more entries and repeatable comparison pairs.
- Standardization must fit that future form model. Do not bake example-specific properties such as lipophilicity or hydrophilicity into generic drug slots.
- Expand the shared variable dictionary where existing variables cannot represent required meanings.
- Do not edit source DOCX files or upload any file in this task.

## Variable and form model
- Reuse `{{药物}}` where one study-drug value is sufficient.
- Add `{{通用名}}` and `{{商品名}}` for FAERS generic and trade-name search terms.
- Add `{{药物列表}}` for the two-or-more study-drug list.
- Add `{{药物1}}` and `{{药物2}}` as the two roles in one repeatable comparison pair. They are not a maximum count for the study-drug list; the future form adds more drug entries and comparison-pair rows as needed.
- Add `{{目标SOC}}`, `{{不良事件}}`, and `{{适应症}}` for the analysis scope and sensitivity-analysis example.
- Do not add fixed lipophilicity/hydrophilicity variables or fixed comparator-count variables.
- Do not change the form UI or engine in this task. Record any missing repeatable-form support as a future integration boundary.

## Work
1. Confirm the exact two source files and record their hashes. Process one source at a time; the user has explicitly authorized proceeding to the multi-drug template after the single-drug output.
2. Add the proposed variable descriptions and examples to the dictionary only. Do not change the replacement engine or existing variable meanings.
3. Map every green-highlighted span in the current source DOCX to an approved variable. Preserve other text, except the smallest connective edits needed to express one target SOC and generic repeatable comparison pairs. Collapse duplicate pair lines within the same strategy. Do not merge separately numbered result tables without user approval; flag any redundancy created by generic placeholders. List each non-green text edit in the audit.
4. Apply mappings with the existing run-aware method. Produce one output DOCX and one audit report for the current source.
5. Verify replacement counts, highlighted-span coverage, formatting preservation, dictionary membership, and source-file hashes.
6. Do not upload. After user review and a later explicit upload authorization, record only the accepted lesson in the standardization Skill.

## Acceptance
- Exactly two standardized DOCX outputs and two audit reports.
- All selected placeholders exist in the dictionary; no dictionary-external placeholder appears.
- G1–G6 all pass for both documents; formatting outside approved replacements is unchanged.
- The single-drug template uses the correct generic/trade-name roles.
- The multi-drug template supports a two-or-more drug list, a repeatable drug-pair concept, and one target SOC per run without fixed hydrophilic/lipophilic assumptions.
- No Bitable fields or source DOCX files change.

## Boundaries
- No changes to the source DOCX files, standardization engine, form UI, Bitable schema or records, unrelated dictionary entries, or existing attachments.
- If a green-highlighted span cannot be mapped to the proposed variables without changing its meaning, stop that span and report the evidence; do not invent another variable.
