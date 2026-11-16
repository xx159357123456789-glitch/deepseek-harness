---
description: "Ingest pipeline and same-day query entry for the KB assistant"
kind: "package-group"
---

# kb/pipeline

English | [中文](README.zh.md)

## Summary

Orchestration for the KB ingest chain: URL in → acquisition (subtitle first, audio fallback, staged failures) → immutable snapshot (`kb-source-store`) → briefing interpretation (`kb-interpret`, behind the R05 fence) → `SourceRecord` + `DailyRecord` + `Run`/`Usage` out. Run idempotency keys on the normalized URL: a succeeded run is reused verbatim on re-ingest, a failed run counts attempts; the same URL with changed content becomes a new source version. Duration rejections and acquisition failures persist as source records carrying `failureStage`/`failureNote` and the marker that no summary may be generated from them — the snapshot of a failure is a failure explanation, not content.

`queryToday`/`searchToday`/`formatTodayAnswer` are the E deliverable: the temporary local entry that answers "今天入库的资料讲了什么" from persistent records alone, including rejected/failed sources kept for processing.

`src/cli.ts` is the M2 driver (not a product entrypoint): `ingest <url>` and `today [--search 关键词]`. It resolves the cookies path from `~/.dsh/video.json`, the ASR endpoint from `~/.dsh/asr.json`, and the model provider from `KB_MODEL_PROVIDERS` (override with `KB_MODEL_PROVIDER`); the data root is `--data-root` or `KB_DATA_ROOT` (default `<cwd>/.kb-data`).

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `ingestUrl` | The full chain with staged failures and run idempotency |
| `queryToday` / `searchToday` / `formatTodayAnswer` | The same-day query entry (E) |
| `segmentsToSnapshot` | Timed segments → locatable snapshot text |

<a id="related-documentation"></a>
## Related documentation

- Milestone spec: `architect/specs/KB-M2-001.md`
- Consumers feed from: `packages/kb/fetch-video`, `packages/kb/fetch-web`, `packages/kb/interpret`, `packages/kb/source-store`

<a id="dev-note"></a>
## Dev Note

- All network and process boundaries (`bilibili`, `web`, `asr`, `model`, `audioPrepare`) are injectable; the suite runs offline and proves idempotency, rejection, dual-failure, partial coverage, missing-key, and the same-day query.
