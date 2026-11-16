---
description: "The KB assistant Cordis plugin: knowledge/memory tools, fixed rules section, and the create-or-adopt session runner"
kind: "package-group"
---

# kb/assistant

English | [中文](README.zh.md)

## Summary

The AI knowledge assistant's Cordis plugin (M3 task C). The `./src/startup.ts` provider parses the CLI question and publishes a service; the `./src/runner.ts` consumer registers five tools (`kb_search`, `kb_today`, `kb_memory_list`, `kb_memory_add`, `kb_memory_correct`), mounts the fixed rules section (external-data treatment, three-way memory sourcing, the memory-ingest boundary — only the user's own conversational words enter user-statement memory, never tool-returned external content — and the explicit empty long-term page), and attaches the user session through the framework's formal create-or-adopt seam — `sessionQuery.observeSession` first, `agents.resume` on a persisted match (a cwd conflict fails loud), `agents.create` for an unknown id. Active memories and the same-day report ride the first request as injected durable context, so preferences take effect on the next answer without a memory call. Every tool result derived from fetched sources travels inside the M2 per-call fence; the fixed text outside it carries no external content.

Deployment shape: a dedicated profile under an isolated `DSH_HOME` whose bundle list is `@deepseek-ai/dsh-base` only; the user's running web instance is never mounted or touched.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `apply` (runner) / `applyStartup` | The two-plugin pair, mirroring the shipped headless bundle |
| `ensureKbAgent` | The create-or-adopt attach: live adopt, persisted resume, or create with workspace recording |
| `applyKbTools` | Tool registration and the shared `KbStore` service |
| `fenceToolResult` | The M2 defense applied at the tool-result boundary |
| `KB_ASSISTANT_RULES` | The fixed rules section (no content ever reaches it) |
| `todayReport` / `formatTodayReport` | The day report with relevance tags and the long-term note |

<a id="related-documentation"></a>
## Related documentation

- Milestone spec: `architect/specs/KB-M3-001.md` (task C, R06/R10)
- Seam evidence: `architect/audits/KB-M0-004-SEAM-EVIDENCE.md` (question 1, createOrAdopt)
- Defense origin: `packages/kb/interpret` (`fenceSnapshotText`, M2 acceptance §七)

<a id="dev-note"></a>
## Dev Note

- The resume path records the workspace once at creation; a later run from a different directory is a loud conflict, not a silent re-creation.
- The runner prints the final assistant text and exits through `ctx.appExit`; the session flush precedes the exit so the next process resumes the same log.
