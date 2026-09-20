# Task Card IMPL-GBD-001: Taolu GBD Host Slice

Status: ready for delegation after baseline freeze.

## Objective and value

Implement one honest GBD feasibility capability on DSH: a Taolu-profile Agent can match a disease against a configured classification workbook, verify relevant GBD literature through PubMed, and persist a replayable result for the Client without creating another runtime or execution API.

## Sources

- Confirmed requirements: `REQ-PLAT-001`, `REQ-INCR-001`, `REQ-DATA-001`, and `REQ-LIFE-001` in [`../requirements.md`](../requirements.md).
- Proposed decision: [Taolu research workbench Agent Note](../../.agents/notes/proposed/feature/2026-09-11-taolu-research-workbench.md).
- DSH anchors: `packages/core/tools/src/index.ts`, `packages/core/session/src/types.ts`, `packages/session/session-projection/`, `packages/web/web/`, and `packages/preset/agent-presets/`.
- Migration evidence only: `D:\claude\taolu\packages\taolu-business\src\gbd.ts`, `packages\taolu-integrations\src\gbd-provider.ts`, `packages\taolu-contracts\src\index.ts:408-483`, and tracked `assets\GBD\GBD.xlsx`.

## Interface contract

### Configuration

- `dataPath`: required absolute or deployment-resolved workbook path; no repository or machine-specific default.
- PubMed request limit, timeout, and retry count are validated configuration. Retry count is fixed to at most one automatic retry for temporary transport, HTTP 429, or 5xx failures.
- Misconfiguration fails at plugin activation when self-contained; a source removed later fails the affected call with a stable error.

### Tool input

```text
name: taolu_gbd_feasibility
input: { diseaseOrTopic: non-empty string, max 500 characters }
```

No country, year, age, sex, incidence, mortality, DALY, SQL, file-path, URL, or arbitrary query field is accepted.

### Tool result and projection

- `tool/call` and `tool/result` are the durable run facts; `ToolCallId` is the run identity.
- A successful result carries concise model-facing text and validated JSON `meta` versioned by this package.
- The Host projection folds only calls whose exact name is `taolu_gbd_feasibility` and exposes the latest call input, status, conclusion, limitations, source records, query record, reading scope, and optional artifact descriptors.
- `no_match` is a successful, limited result. It states only that the configured workbook has no verified exact match.
- PubMed unavailable after one retry preserves a table result as `conditional`; it is not a fabricated literature verification and not a complete success.
- Failure and cancellation produce stable error identities. A retry creates a new ToolCallId and never changes the previous terminal record.
- A call without a result is `running` while the Session runs and is presented as `interrupted` when the Session is no longer running; it never appears completed.

### Source behavior

- Read the first configured worksheet and retain workbook basename, second-precision modification time, sheet name, one-based source row number, and a bounded row snapshot.
- Match normalized Chinese or English disease labels conservatively. A specific subtype must not silently inherit a parent-disease success.
- Query PubMed through existing `ctx.web.fetch`; do not add a direct HTTP client or a second Web capability.
- Record the exact PubMed query, execution time, total count when returned, bounded articles, and actual reading scope. Titles-only or abstracts-only evidence says so.
- Every retained string, list, result, and response has a configured or protocol-owned bound.

## Architecture constraints

- Implement one package at `packages/taolu/gbd/`; do not create a general module registry in this task.
- Implement one bundle at `packages/bundle/taolu-web/` that layers on standard Web and provides a Taolu preset. The preset is resolved relative to the bundle and contains no filesystem, shell, subagent, workflow, or coding persona unless this card is amended.
- The right-panel shortcut is out of this task; there is no Client-to-provider Remote or HTTP route.
- Do not modify Agent Loop, Session format, core tool/session types, Web service, standard Web bundle, or existing client shells.
- Do not copy the source workbook, credentials, Taolu runtime data, logs, or user records.

## Allowed files

- `packages/taolu/gbd/`
- `packages/taolu/README.md`, `packages/taolu/README.zh.md`, `packages/taolu/README.i18n.yaml`
- `packages/bundle/taolu-web/`
- `packages/bundle/README.md`, `packages/bundle/README.zh.md`, `packages/bundle/README.i18n.yaml`
- `tsconfig.host.json`, `tsconfig.json`
- `pnpm-lock.yaml`

All other files are forbidden. Generated documentation or catalogs outside this list become a later task; do not broaden scope implicitly.

## Required tests and evidence

- Unit tests for parsing, exact bilingual match, subtype non-fallback, bounds, missing file, no match, cancellation, PubMed success, PubMed unavailable, and the single retry owner.
- Projection tests for call/result correlation, failure, cancellation, pending/interrupted interpretation inputs, replay, and unrelated tools.
- A non-unit REAL composition test loads the bundle/preset through Loader and proves the tool and projection are active and dispose correctly.
- A real-source acceptance command uses `TAOLU_GBD_DATA_PATH` or the approved config to read `D:\claude\taolu\assets\GBD\GBD.xlsx`; it must not modify that source.
- A real PubMed check records only non-sensitive query/result metadata. A missing network is reported, not replaced by a fixture claim.
- Run focused package tests, relevant package/config/dependency checks, typecheck for affected aggregates, documentation pairing checks, and `git diff --check`.

## Completion report

Report changed files, commands and exit codes, real-source evidence versus fixtures, remaining blockers, and any requested contract change. Do not self-accept the task.

## Agent route

Implementation must use `deepseek-official/deepseek-flash`; no GPT route is authorized.
