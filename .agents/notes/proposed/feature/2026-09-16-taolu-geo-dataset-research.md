# Agent Note: GEO dataset research as a built index artifact

Status: proposed

English | [中文](2026-09-16-taolu-geo-dataset-research.zh.md)

## Problem

The GEO module answers feasibility for one named series, but a scheme is designed from a set of datasets found by a disease term plus species, tissue, sequencing type, tumour type, clinical, and prognosis conditions. The upstream GEOAI workbench answers that search from a Python service over a 2026-05-07 analysis workbook — a sidecar, with vector retrieval — and the deployment asked for the knowledge base itself, "写好 saas 和 skill", without a sidecar and without vector search. Two facts made the shape of the answer non-obvious: the workbook is large enough that reading it is a decision, and the same GSE appears on many rows that disagree.

## Proposal

Ship the deployment's curated workbook as one built JSONL index, and a model-facing `taolu_geo_dataset_search` tool that reads it in place.

## Why the knowledge base is a built artifact instead of a workbook read in place

Reading the workbook per process was the first choice and the measurements rejected it: 11–49 s and roughly 880–900 MB RSS to parse it, one `RangeError` stack overflow in 8 runs, and 423 MB retained if the parsed index is kept for the process lifetime — against sibling tools whose largest input is 7 MB. The build is the decision that overrides the "no build step" preference of the other taolu readers, so it must beat the alternative on evidence, not taste, and this work keeps the two failure arms apart: a reader crash is a build failure, never a tool failure.

`scripts/build-geo-library.ts` converts the workbook (sha256 `c7270eed05a1bdccd56d0cebb90e7ec430c3b88c3eb664275ff0b718c9d49722`, 171,376 rows) into 146,258 records / 132,590,397 bytes after dropping 118 blacklisted rows. It runs from a checkout as `node --stack-size=4000 --import tsx/esm scripts/build-geo-library.ts <source-workbook> <target-jsonl>`: the flag is pinned because the workbook reader overflows Node's default stack on this workbook, measured at one failure in 8 runs. The script is not in the published `files` list, so a deployment ships the artifact and not the workbook.

The artifact is not in version control. A deployment rebuilds it once with the command above, which is the same deployment convention the GBD, MR, cohort-dictionary, and network-pharmacology tools follow.

## Why the merge and normalization happen at build time

18,075 GSEs carry several workbook rows, and those rows disagree: 4,821 on species, 1,932 on sequencing type, and 13,732 on tissue. Species alone has 13 measured spellings, including `[]` for unknown. Resolving that per call would repeat a merge on every request and leave the disagreement visible in results, so the build merges by GSE, takes the union of the multi-valued columns, drops the rows the workbook's own blacklist column marks, and normalizes species and sequencing types. A value outside the closed `测序类型` vocabulary fails the build instead of being dropped silently.

The term index the search builds is `diseaseKeywords` ∪ `terms` ∪ the parts of the `疾病` text. `diseaseKeywords` is populated on every record while the group-derived `terms` are populated on only about a quarter of them, so an index built from `terms` alone would leave most of the library unreachable.

## Why matching reuses `disease-taxonomy` rather than a second level scale

`dsh-taolu-disease-taxonomy` already owns synonym lookup and a 0–3 match level, and this tool is its first consumer. A second scale would give the deployment two answers to "how close is this name to that disease", and the two would drift. Expansion happens through `getSynonyms` before the index is read, so `乳腺癌` reaches a record that spells the disease `Breast cancer`, and each candidate is then scored by the taxonomy's `computeMatchLevel` against the record's own `疾病` text.

Matching is exact on index terms. `转录组` is matched as a complete `、`-split segment rather than as a substring, because substring matching for that token returns the entire 146,258-record library, and no prefix or suffix fallback exists; GEOAI's original index lookup had one, and adding it is deferred pending evidence that recall is insufficient.

## Why there is no sample count

The workbook has no sample-count column. GEOAI derived example counts either downstream from the download pipeline or from a seven-pattern parse of the free-form group text, which this tool shows verbatim instead. A `minSamples` filter would therefore filter on a number this package does not have, so v1 has no such field; a parsed count is deferred, and `taolu_geo_feasibility` remains the way to read a real sample structure for one GSE.

## Why no recorded-session snapshot and what pins the behavior instead

The replay harness covers only the `headless` profile, while this tool is mounted on the taolu profiles, so a snapshot cannot be recorded for it today — a harness capability gap rather than a missing corpus. The gap is a deferred item, and the replacement evidence is this package's REAL composition test (a test-only `cordis.yml` booted through the vendored Loader against a fixture JSONL index, covering registration, one real call, and disposal), the client and bundle suites, and a call against the real built artifact.

## Verification

`pnpm run verify-translation-pairing packages/taolu/README.md packages/taolu/tool-geo-datasets/README.md` and the note's own gates run against the triplet in this change. The duplication gate was re-measured at HEAD rather than assumed: the freeze-time baseline was 82 clones / 1,165 duplicated lines over 1,921 files, and this change reports 89 clones / 1,252 duplicated lines over 1,933 files, both exits 1. The added pairs are the shared tool skeleton this package has in common with the seven sibling taolu tools — `tool-geo-datasets/src/projection.ts` ×3, `src/tool.ts` ×1, `src/wire.ts` ×1 — plus `ui-taolu-research/src/client/GeoWorkspace.tsx` ×2, the record-view rows all six workspaces share; the sibling counts that also rose are the other side of those same pairs, not independent additions.

## Acceptance criteria

- A deployment that names a built index reaches dataset matches for a disease term plus the six filters, and a `no_match` states that this index holds none rather than that GEO holds none.
- The three truncation disclosures stay separate in both the result and its model-facing text, and every failure carries one of the five stable codes.
- A removed index reports `SOURCE_MISSING` on the next call, and a replaced index is re-read.
- The duplication measurement above is reproducible with `pnpm run duplication` on the change.

## Risks

- The index is a dated snapshot (2026-05-07), not all of GEO and not live; a dataset published later is absent, and the result conclusion says so.
- The blacklist the build reproduces is the workbook's own column only; the two runtime filters the previous toolchain applied are not part of it, so a dataset excluded there can still be returned.
- The duplication increase is accepted rather than refactored: the duplicates are the symmetry this repository asks for between parallel values (`packages/AGENTS.md`), and the same families account for all 82 pre-existing clones. De-symmetrizing this one copy would leave the package unlike its seven siblings while removing nothing elsewhere. The principled fix is a shared taolu tool-skeleton helper, which touches seven existing packages and therefore needs its own task card; it is deferred, and the gate stays red at the higher count until then.
- A rebuilt index changes what the tool answers with no code change; the result carries the index path, bytes, mtime, SHA-256, and records read, so an answer identifies the artifact behind it.

## Alternatives considered

- **Reading the workbook in place on every call or per process**: rejected on measurement — 11–49 s, ~880–900 MB RSS, one stack overflow in 8 runs, and 423 MB retained for a process-lifetime index.
- **A Python sidecar over the GEOAI service**: rejected by the deployment's requirement that the knowledge base come into the harness itself; it would also add a second runtime and a network hop to a tool that is otherwise a local file read.
- **Vector retrieval over the same corpus**: rejected as out of scope for this round. The deployment asked for the reviewed table's own semantics, and the disease taxonomy already supplies the synonym and level behavior a keyword search needs.
- **A second match-level scale inside this package**: rejected because `disease-taxonomy` owns that vocabulary and this tool is its first consumer; two scales would drift.
- **Parsing example counts out of the group text at build time**: deferred rather than rejected — it needs the seven-pattern rule to be pinned against real cases first, and a wrong count is worse than no count in a feasibility answer.
- **Substring matching for `转录组`**: rejected because it returns the entire library for a token that names a third of the sequencing vocabulary.
