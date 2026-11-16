---
description: "Bounded web fetch and readability main-text extraction for the KB assistant"
kind: "package-group"
---

# kb/fetch-web

English | [中文](README.zh.md)

## Summary

Generic web page acquisition for the KB ingest pipeline (handover M2-C). One bounded HTTP fetch (size cap + timeout + browser UA) followed by readability-based main-text extraction over jsdom (`@mozilla/readability`). The result is the extracted main text plus metadata (title, page language, text length) — the exact text the pipeline stores as the immutable snapshot, so interpretation evidence stays locatable.

Extraction failures name their stage (`http`, `content-type`, `oversized`, `parse`, `extract`, `extract-empty`); the pipeline records the stage, never a guess. The fetcher is injectable and the unit tests run offline.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `fetchWebPage` | Bounded fetch + main-text extraction with staged failures |
| `DEFAULT_WEB_FETCH_CONFIG` | 5 MB / 30 s defaults, overridable |

<a id="related-documentation"></a>
## Related documentation

- Review notes (extraction library choice): `D:\zstp\AI知识助手_交接文档评审\评审意见.md` §四 (readability/trafilatura as现成件)
- Consumer: `packages/kb/pipeline`

<a id="dev-note"></a>
## Dev Note

- `jsdom` version is pinned to the repository root's existing devDependency; `@mozilla/readability` is the only new runtime dependency introduced by the KB packages.
