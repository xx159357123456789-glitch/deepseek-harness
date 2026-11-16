---
description: "SQLite source/record store for the AI knowledge assistant: immutable snapshots, URL+hash idempotency, daily records, runs and usage"
kind: "package-group"
---

# kb/source-store

English | [中文](README.zh.md)

## Summary

Persistence layer of the AI knowledge assistant (KB prefix, parallel to taolu, no framework behavior change). It implements the handover document §6 minimum data contract for the local-first milestone: `SourceRecord` (stable id, original and normalized URL, platform, timestamps, immutable snapshot id, content hash, method web/subtitle/audio, coverage and acquisition status), `DailyRecord` (interpretation bound to the exact source version, key claims with locators, topics, queryable time, pending-merge flag), and `Run`/`Usage` (idempotency key, scope, attempts, artifacts, error, provider consumption with actual/estimated/unknown accuracy).

Idempotency key = normalized URL + content hash. Re-ingesting the same URL with unchanged content reuses the existing source; changed content opens the next version with a new immutable snapshot file. Snapshots are plain text files under `<dataDir>/snapshots/<sourceId>/` and are never rewritten or deleted by later versions. Storage is one SQLite file per data root via `node:sqlite` — no database server, no new runtime dependency.

The package registers nothing on any Cordis seam and performs no network or model access; consumers (`kb-pipeline`) compose it.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `KbStore` | All record operations: `upsertSource`, daily records, `startRun`/`finishRun`, `recordUsage`, date queries |
| `normalizeUrl` / `detectPlatform` / `bilibiliBvId` | URL normalization (tracking decoration removed, Bilibili `p` kept) and platform detection |
| `contentHash` | SHA-256 hex of snapshot text — the content half of the idempotency key |
| `openKbDatabase` / `resolveDataPaths` / `KB_SCHEMA_VERSION` | Connection and monotonic schema version |
| `KbNormalizeError` | Thrown for non-absolute URLs |

<a id="related-documentation"></a>
## Related documentation

- Handover contract: `architect/specs/KB-M2-001.md` and `D:\zstp\AI知识助手_交接文档评审\交接说明_提取.md` §6
- Consumer: `packages/kb/pipeline`

<a id="dev-note"></a>
## Dev Note

- `node:sqlite` is experimental in Node 24 and prints an `ExperimentalWarning`; that is expected noise, not a failure.
- Coverage state is asserted by the fetcher, never inferred here; `partial` must stay visible end to end (handover R05).
