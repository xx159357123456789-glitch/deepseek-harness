# Agent Note: Template standardization as an autonomous engine, dictionary, and skill

Status: implemented

English | [中文](2026-10-08-template-standardize-skill.zh.md)

## Problem

The taolu business runs on a three-step paradigm — AI standardizes a template, AI researches, AI generates the scheme — and step one had no engineering behind it. Every standardization of a raw scheme docx was a throwaway script: the morning's GSFM trial lived in `.artifacts/template-standardize/standardize-gsfm.mjs`, hardcoded to one document and one mapping, with ad-hoc asserts instead of gates. An AI that authors replacements directly in a docx cannot be trusted without a human reading the result, so the product's own direction — AI autonomous, humans only as fallback — broke at the first step.

## Decision

The deterministic engine applies dictionary-based mappings (`[{ find, replace, expected }]`) and checks six mechanical properties. The [skill](../../../../assets/taolu/skills/template-standardize.md) first reads preserved document structure, associates field labels with existing values, and records every reference before choosing variables from [the dictionary](../../../../scripts/template-vars.json). Independent business review precedes application; actual output comparison and two complete test fills follow it. Green mechanical gates permit a local candidate, not a claim that field recognition, business content, or Word pages have passed. Any red gate names the offending mapping and writes no deliverable.

### The six gates carry the proof

G1 structure (non-empty paragraph count and the tag sequence outside `w:t` are byte-identical), G2 zero residue (each `find` survives only inside its own replacement, allowed at exactly hits × occurrences-of-find-inside-replace, so self-referential rules stay legal), G3 dictionary closure (every `{{…}}` name and `[…]` marker must be a dictionary member — unknown tokens are rejected toward the pending-entry process, never invented), G4 grammar (curly pairs closed, non-empty, non-nested), G5 equivalence (the output must equal a byte-exact flat-text replay of the mapping chain, and stripping every consumed slot span from both sides must leave identical text), G6 counts (each mapping's actual hits equal its declared `expected`). The replacement kernel is the GSFM-validated one: matches are located on concatenated paragraph text and rewritten in place, because Word splits phrases across `<w:t>` runs — on the golden sample `硬度-免疫-纤维化` does not exist in the raw XML at all.

### The equivalence replay is chain-aware, which the golden sample forced

The first implementation compared literal strippings — remove every `find` from the original, every `replace` from the output — and the GSFM sample failed it by exactly two characters: the rule `{{疾病}}（） → {{疾病}}（{{疾病_英文}}）` is chained (its find is a previous rule's output), so the empty parentheses vanish inside the chained replacement on the output side but survive stripping on the original side. The shipped G5 replays the whole chain with sentinels on the evolving text (each find matches on the reconstructed view, the matched span maps back to a consumed span of the pristine text and becomes one sentinel), then compares that replay's stripped text against the reverse-undo of the output. Both sides read 2689 characters on the golden sample; the naive reading was mathematically wrong for any chained mapping, not merely buggy.

### The dictionary is the extension point, and pending entry is the escalation

Dictionary v2 contains curly variables, bracket-marker patterns, recognition hints, data-quality tags, and the pending-entry policy. New entries require authorized review and retain their source; adding a variable does not change the engine or the dictionary schema number. Topic selection follows document roles, not a literal-text hint. A missing concept stops only the affected field and remains recorded as a capability gap.

### Family routing and evidence for variability

The [skill](../../../../assets/taolu/skills/template-standardize.md#3-先建字段原值与全部引用表) routes bibliometrics, FAERS, network pharmacology/toxicology, and omics/combined analyses before selecting slots. A variable needs document-role or explicit user evidence that it changes with the case; a field label, dictionary entry, or absence of a prohibition supplies none. Platforms, concrete datasets, and database menus serve different roles. The current owner-specified bibliometric scheme retains `Web of Science Core Collection (WoSCC)` and varies only its topic references and complete query; this does not restrict every bibliometric scheme to that database. Network and omics routing provides a role-assessment framework, not unconfirmed keyword-replacement rules. Unknown families remain unlearned, and combined schemes are assessed per analysis part.

The skill is an execution guide, not a runtime guard. Actual DOCX comparisons reject a changed fixed database even when the six mechanical checks accept its mapping. Existing FAERS identity/pairing rules, method and tier preservation, species evidence, and attachment safeguards remain in force.

### Topic roles and the narrow return-bookmark rule

`{{研究主题}}` denotes a bibliometric topic or field, including combined disease-and-technology topics; `{{研究对象}}` retains its sample-source/population meaning. Literal wording alone cannot choose either role. Adjacent zero-width `_GoBack` start/end nodes inside one complete field may end at the replacement-slot edge only after structural inspection and a second package search prove that they enclose no content and have no package-internal REF, PAGEREF, or link reference. Name, id, both elements, order, and paragraph remain unchanged. Content bookmarks, comments, fields, and links have no such exception. Application return navigation and unknown external references are not verified by package comparison.

### Wiring

`jszip` (^3.10.1, already in the tree via docx-preview) becomes a root devDependency; the engine imports it directly instead of the trial script's store-path `createRequire`. The skill lands in the skills README tree and hit map under the scheme branch, beside the downstream fill flow of [2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.md): that note owns filling a standardized template with customer data, this one owns producing it.

## Alternatives considered

**Pure instruction skill — the agent writes a temporary script per document.** That is the status quo this change removes: no machine verification, results differing per run, exactly the manual instability the owner asked to eliminate. Rejected.

**Rebuild documents through a docx object-model library.** A DOM-based writer rewrites the whole document, so byte stability outside the replaced runs is lost by construction, and the dependency would be new rather than already in the tree. The run-aware block rewrite over raw XML keeps every `w:t`-external byte identical, which is what G1 asserts. Rejected.

**Treat green mechanical gates as complete acceptance.** The gates check a supplied mapping, not whether the original field values and every reference were identified. The skill therefore requires independent business review and comparison of actual artifacts; missing page evidence remains explicitly unverified.

## Consequences

Standardizing a raw docx is now a repeatable pipeline with a machine-checkable delivery bar, and the audit report is a business artifact the reviewer can read (mapping table, hit counts, placeholder summary, gate verdicts). New slot vocabulary is a dictionary edit; new gate semantics are engine work — the split keeps the calibration loop cheap. The dictionary's hints encode the GSFM dataset-context discipline (training/validation/GEO-pair lines map to different variables), which is the part most tempting to shortcut and most costly to get wrong. The engine deliberately does not touch files when a gate is red, so a red run cannot contaminate the template library.

## Testing

The focused suite in `scripts/template-standardize.spec.ts` exercises the GSFM six-gate path, actual CLI output, dictionary rejection, incorrect hit counts, self-reference, and cross-run replacement. Additional cases distinguish a research topic from a sample source and demonstrate the permitted zero-width return-bookmark result and excluded structures. Mechanical fixtures do not prove autonomous recognition on a new document. Business verification compares every field and reference in actual full-document outputs, tests two distinct complete fills, and rejects retained original values, duplicate definitions, fixed WoSCC converted to a slot, and fixed WoSCC replaced by another database. The focused regression suite writes and rereads real DOCX samples for the fixed-source cases; it does not install a production semantic guard. Word/page verification is reported separately and requires real visible evidence.
