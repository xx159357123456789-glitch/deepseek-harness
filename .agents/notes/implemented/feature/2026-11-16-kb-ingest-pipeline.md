# Agent Note: KB business packages and the local-first ingest pipeline

Status: implemented

English | [中文](2026-11-16-kb-ingest-pipeline.zh.md)

## Problem

The AI knowledge assistant (handover document `D:\zstp\AI知识助手_交接文档评审\交接说明_提取.md`, milestone spec `architect/specs/KB-M2-001.md`) needs a source-processing chain — Bilibili/web links in, acquisition, immutable snapshots, briefing interpretation, persistent records, same-day query — that must live beside the existing taolu business without touching framework `packages/` behavior. The contract (§6) demands immutable source snapshots, idempotent re-ingest distinguishing "same content" from "new version", usage bookkeeping from the first round, and a prompt-injection rule (R05) treating external content strictly as data.

## Decision

A new `packages/kb/` package group holds the business layer, parallel to `packages/taolu/`:

- `source-store` — SQLite via `node:sqlite` (zero new runtime dependencies), one file per data root (`<dataRoot>/kb.sqlite`), snapshots as plain files under `snapshots/<sourceId>/` that later versions never rewrite. Idempotency key = normalized URL + SHA-256 content hash; unchanged content reuses the source, changed content opens the next version. `Run` rows count attempts and reuse succeeded runs by idempotency key; `Usage` rows keep actual/estimated/unknown accuracy (unknown never recorded as zero).
- `fetch-video` — subtitle-first Bilibili acquisition through the player API with SESSDATA cookies, a mandatory coverage verdict per source (the M0 probe measured AI subtitles at 7%/19% coverage), danmaku as metadata-only assist corpus, a 60-minute rejection rule, and an audio fallback speaking the OpenAI `/audio/transcriptions` dialect of the locally deployed sherpa-onnx service.
- `fetch-web` — bounded fetch + `@mozilla/readability` main-text extraction; the only new runtime dependency the KB group introduces (jsdom stays pinned to the root devDependency).
- `interpret` — briefing generation behind a structural injection defense: a per-call random fence wraps content, content cannot forge the fence close, the interpreter rules are a compile-time constant, and the coverage verdict is pipeline input. Missing API keys resolve through the repository's existing configuration (`apiKeyEnv` names from the web profile patch, then `~/.dsh/.credentials.yaml` refs) and produce a structured `missing-key` failure, never a fabricated briefing.
- `pipeline` — orchestration with staged-failure persistence (failure snapshots are explicitly marked "not content, no summary may be generated from them") and the temporary same-day query entry (`queryToday`/`searchToday`), driven by `src/cli.ts` with data root `--data-root`/`KB_DATA_ROOT`.

Every network and process boundary is an injectable parameter, so the vitest suites run offline.

## Alternatives considered

- **Cordis tool plugin now** — rejected for M2: the milestone spec keeps the formal query/dispatch surfaces for M3+; a plain library plus CLI avoids inventing product surfaces the milestones have not specified. The packages register nothing, so promoting them into tools later is additive.
- **A SQLite driver dependency (better-sqlite3)** — rejected: Node 24's built-in `node:sqlite` covers the synchronous single-process access pattern and keeps the dependency graph unchanged.
- **Regex/DOM-heuristic article extraction** — rejected per the repository's dependencies-over-hand-rolling policy; readability over jsdom is the maintained canonical pair the review notes named.
- **LLM-judged injection filtering** — rejected: filtering heuristics are deniable; the fence-plus-fixed-rules structure is testable byte-for-byte (the suite proves hostile material reaches the model only inside the fence and `rm -rf`-style lines stay data).

## Consequences

- The KB business is deployable as a coherent group (server deployment mirrors taolu: install the group, mount nothing), and `.kb-data/` is gitignored so business data never enters the repository.
- The coverage and failure semantics are enforced in types and records end to end: partial coverage cannot silently read as full, and failed/rejected sources persist with the stage that stopped them.
- Same-day query today is substring search over today's records; Chinese/English mixed recall quality remains an M3 concern (review note T3: FTS5 trigram or jieba), and nothing here pretends otherwise.
- The first `pnpm install` after adding `@mozilla/readability` grows the lockfile by that subtree; no other dependency moved.

## Testing

`packages/kb/*/tests` (57 cases) cover normalization/idempotency/versioning, staged acquisition failures, coverage verdicts, the rejection rule, the injection defense end to end, run reuse and usage accuracy, and the same-day query. All run offline against injected fetchers.

## Related

- [KB-M2-001 milestone spec](../../../architect/specs/KB-M2-001.md)
- [M0 closing summary](../../../architect/audits/KB-M0-001-CLOSING-SUMMARY.md)
