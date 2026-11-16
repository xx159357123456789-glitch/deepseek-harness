---
description: "Full-text retrieval for the AI knowledge assistant: FTS5 trigram corpus, CJK sliding-window queries, and the empty-by-contract long-term knowledge page"
kind: "package-group"
---

# kb/retrieval

English | [中文](README.zh.md)

## Summary

Full-text retrieval over the KB corpus (M3 task A). One FTS5 `trigram` row per interpreted record carries the title, briefing, key claims, immutable snapshot text, and topics; a runtime probe asserts the tokenizer exists before anything depends on it. Queries are tokenized into quoted trigram phrases (CJK sliding window, lowercase ASCII words) OR-joined for recall; sub-trigram terms travel as LIKE terms scanned over candidate rows, bounded by the date filter. Cross-language recall is a baseline assertion, not an optimization: a Chinese query reaches English-language sources through their Chinese briefings, an English term reaches Chinese sources through kept original terms. The `kb_longterm_knowledge` table exists and stays empty by contract until the M4 nightly merge; every answer states the empty page explicitly.

The package registers nothing and performs no network or model access.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `indexRecord` / `reindexDate` | Corpus writes: one row per record; date backfill from the store alone (no model calls) |
| `searchKnowledge` / `formatSearchHits` | bm25-ranked hits with source locators, relevance tags, and the long-term page note |
| `parseQuery` / `tokenizeDocument` / `MIN_TRIGRAM_QUERY_LENGTH` | The shared query/document tokenization contract |
| `probeFtsAvailability` | Runtime FTS5 + trigram availability probe |

<a id="related-documentation"></a>
## Related documentation

- Milestone spec: `architect/specs/KB-M3-001.md` (task A)
- Store schema: `packages/kb/source-store` (schema v2, `kb_fts` and `kb_longterm_knowledge`)

<a id="dev-note"></a>
## Dev Note

- `tokenize = 'trigram'` is load-bearing: with the default unicode61 tokenizer contiguous CJK text is one token and phrase queries fail (probed, not assumed).
- The LIKE scan is bounded by the date filter when set; at single-user daily volume it is a small scan, and the bound is stated here rather than hidden.
