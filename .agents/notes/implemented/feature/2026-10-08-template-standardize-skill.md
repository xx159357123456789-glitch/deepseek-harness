# Agent Note: Template standardization as an autonomous engine, dictionary, and skill

Status: implemented

English | [中文](2026-10-08-template-standardize-skill.zh.md)

## Problem

The taolu business runs on a three-step paradigm — AI standardizes a template, AI researches, AI generates the scheme — and step one had no engineering behind it. Every standardization of a raw scheme docx was a throwaway script: the morning's GSFM trial lived in `.artifacts/template-standardize/standardize-gsfm.mjs`, hardcoded to one document and one mapping, with ad-hoc asserts instead of gates. An AI that authors replacements directly in a docx cannot be trusted without a human reading the result, so the product's own direction — AI autonomous, humans only as fallback — broke at the first step.

## Decision

Standardize the validated GSFM algorithm into a deterministic engine with machine verification, and let the AI own only the slot-recognition half. Three artifacts ship together: `scripts/template-standardize.ts` (the engine CLI), `scripts/template-vars.json` (variable dictionary v1), and the business skill `assets/taolu/skills/template-standardize.md` registered in the skills READMEs. The workflow: AI reads `extract` output, produces a mapping json (`[{ find, replace, expected }]`) against the dictionary, and the engine applies it run-aware and self-verifies through six gates — all green delivers the standardized docx plus an audit report with no human review, any red gate names the offending mapping and writes nothing.

### The six gates carry the proof

G1 structure (non-empty paragraph count and the tag sequence outside `w:t` are byte-identical), G2 zero residue (each `find` survives only inside its own replacement, allowed at exactly hits × occurrences-of-find-inside-replace, so self-referential rules stay legal), G3 dictionary closure (every `{{…}}` name and `[…]` marker must be a dictionary member — unknown tokens are rejected toward the pending-entry process, never invented), G4 grammar (curly pairs closed, non-empty, non-nested), G5 equivalence (the output must equal a byte-exact flat-text replay of the mapping chain, and stripping every consumed slot span from both sides must leave identical text), G6 counts (each mapping's actual hits equal its declared `expected`). The replacement kernel is the GSFM-validated one: matches are located on concatenated paragraph text and rewritten in place, because Word splits phrases across `<w:t>` runs — on the golden sample `硬度-免疫-纤维化` does not exist in the raw XML at all.

### The equivalence replay is chain-aware, which the golden sample forced

The first implementation compared literal strippings — remove every `find` from the original, every `replace` from the output — and the GSFM sample failed it by exactly two characters: the rule `{{疾病}}（） → {{疾病}}（{{疾病_英文}}）` is chained (its find is a previous rule's output), so the empty parentheses vanish inside the chained replacement on the output side but survive stripping on the original side. The shipped G5 replays the whole chain with sentinels on the evolving text (each find matches on the reconstructed view, the matched span maps back to a consumed span of the pristine text and becomes one sentinel), then compares that replay's stripped text against the reverse-undo of the output. Both sides read 2689 characters on the golden sample; the naive reading was mathematically wrong for any chained mapping, not merely buggy.

### The dictionary is the extension point, and pending entry is the escalation

Dictionary v1 holds the curly variables (the TEMPLATE_SPEC word list plus the GSFM increments 训练集数据集/验证集数据集 and 研究对象), the bracket-marker patterns (`[数据集]`, `[训练集 N个]`, `[验证集 N个]`, `[N个]`, `[英文名]`, `[英文检索式]`), the recognition hints (line-start labels, `GSE\d+`, the GEO-pair line), the data-quality tag vocabulary from the Feishu routine word list, and the pending-entry policy. A slot type the dictionary cannot express goes into the audit report's pending section for human review and enters as a dictionary version — adding a variable never touches engine code.

### Wiring

`jszip` (^3.10.1, already in the tree via docx-preview) becomes a root devDependency; the engine imports it directly instead of the trial script's store-path `createRequire`. The skill lands in the skills README tree and hit map under the scheme branch, beside the downstream fill flow of [2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.md): that note owns filling a standardized template with customer data, this one owns producing it.

## Alternatives considered

**Pure instruction skill — the agent writes a temporary script per document.** That is the status quo this change removes: no machine verification, results differing per run, exactly the manual instability the owner asked to eliminate. Rejected.

**Rebuild documents through a docx object-model library.** A DOM-based writer rewrites the whole document, so byte stability outside the replaced runs is lost by construction, and the dependency would be new rather than already in the tree. The run-aware block rewrite over raw XML keeps every `w:t`-external byte identical, which is what G1 asserts. Rejected.

**Human review before every delivery.** The owner set the direction explicitly: autonomy must be machine-proven, with humans as the escalation path, not a mandatory reader. The gates are that proof; review is reserved for red gates, low-confidence slots, and pending dictionary entries. Rejected as the default path.

## Consequences

Standardizing a raw docx is now a repeatable pipeline with a machine-checkable delivery bar, and the audit report is a business artifact the reviewer can read (mapping table, hit counts, placeholder summary, gate verdicts). New slot vocabulary is a dictionary edit; new gate semantics are engine work — the split keeps the calibration loop cheap. The dictionary's hints encode the GSFM dataset-context discipline (training/validation/GEO-pair lines map to different variables), which is the part most tempting to shortcut and most costly to get wrong. The engine deliberately does not touch files when a gate is red, so a red run cannot contaminate the template library.

## Testing

`pnpm exec vitest run scripts/template-standardize.spec.ts` — 12 passing. The golden path pins the six-gate green run, the placeholder counts (`{{疾病}}`7, `{{疾病_英文}}`1, `{{表型}}`7, `{{训练集数据集}}`3, `{{验证集数据集}}`3), the 54 non-empty paragraphs, the byte-equal stripped equivalence, and the full CLI delivery (output docx plus audit report). The run-split case proves the trap is real (the phrase is absent from the raw XML) and handled. Three bad mappings go through the real CLI: a dictionary-external variable trips G3 with the pending-entry hint, a wrong `expected` and a nonexistent `find` each trip G6 — all three exit nonzero, name the gate, and write no output file. Dictionary integrity pins the required curly variables and compiles every bracket pattern against sample tokens. Synthetic docx bytes pin the self-referential allowance and a cross-run replacement at kernel level.
