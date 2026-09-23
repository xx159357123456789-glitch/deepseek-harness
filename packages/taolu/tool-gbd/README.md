---
description: "A configured GBD classification lookup with PubMed literature verification for deployments composing, configuring, or debugging the taolu_gbd_feasibility tool and its taoluGbd projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-gbd

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: is a named disease or topic an entry in the deployment's configured GBD classification workbook, and does PubMed hold GBD literature for it. The model calls `taolu_gbd_feasibility` with one request string; the result carries the matched worksheet row with its provenance, the PubMed request record with the articles actually read, and an explicit reading scope. It never returns incidence, mortality, DALY, country, year, age, or sex values, because the configured source holds none.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin where a session should be able to check a topic against the configured workbook. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-gbd'
  config:
    dataPath: /srv/taolu/assets/GBD.xlsx
    maxWorkbookBytes: 4194304
    maxWorkbookRows: 5000
    maxRowColumns: 8
    maxCellChars: 512
    maxQueryChars: 500
    maxMatchCandidates: 8
    pubmedRequestTimeoutMs: 15000
    pubmedMaxArticles: 2
    pubmedMaxTitleChars: 512
    pubmedMaxAbstractChars: 4096
    pubmedMaxSourceChars: 256
    pubmedMaxResponseChars: 524288
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `dataPath` | yes | Workbook to read. No machine or repository default exists; an unusable path fails at activation |
| `maxWorkbookBytes` | yes | Byte bound checked against the open descriptor before the read |
| `maxWorkbookRows`, `maxRowColumns`, `maxCellChars` | yes | Row, column, and per-cell retention bounds |
| `maxQueryChars` | yes | Character bound on one request string |
| `maxMatchCandidates` | yes | Exact matches one call may report before it fails with `MATCH_OVERFLOW` |
| `pubmedBaseUrl` | no | E-utilities base URL; defaults to the NCBI endpoint |
| `pubmedRequestTimeoutMs` | yes | Cooperative timeout of one PubMed request |
| `pubmedMaxRetries` | no | Automatic retries after a temporary failure; defaults to 1 and is capped at 1 |
| `pubmedMaxArticles` | yes | Articles one verification reads; paired with `pubmedMaxResponseChars` — the complete efetch response body must fall inside that bound, and a single article record can exceed 200,000 characters, so raise the response bound before raising the article count |
| `pubmedMaxTitleChars`, `pubmedMaxAbstractChars`, `pubmedMaxSourceChars` | yes | Per-field retention bounds |
| `pubmedMaxResponseChars` | yes | Character bound on one PubMed response body; paired with `pubmedMaxArticles`, which must stay low enough that one efetch response falls inside it |
| `gatewayUrl` | no | Base URL of the remote-mode gateway (`GET {gatewayUrl}/api/gbd/check`); empty (default) keeps local workbook mode. A non-blank value skips the local workbook and PubMed checks at activation and routes every run through the gateway, which executes the same `runFeasibility` server-side and returns the identical result JSON |
| `gatewayRequestTimeoutMs` | no | Timeout of one gateway request in remote mode, ms; defaults to 120000 and must sit above the gateway's own 90s call budget |

Activation also checks each bound against the ceiling its reader enforces, so a configuration cannot produce a payload the package's own validation would reject.

### Outcomes

| Status | Meaning |
|---|---|
| `completed` | An exact worksheet match and at least one article abstract were read |
| `no_match` | The configured workbook holds no exact match for the request; this is not a claim about GBD coverage |
| `conditional` | Table evidence stands, and the literature verification is unresolved: titles only, a count without an article, or an unavailable source |
| `failed` | The run settled with a stable error code; no value is returned |
| `cancelled` | The caller aborted; a retry is a new call with a new call id |

### Failures and recovery

Every failure carries a stable code: `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, `INVALID_WORKBOOK`, `EMPTY_WORKBOOK`, `INVALID_INPUT`, `MATCH_OVERFLOW`, `PUBMED_UNAVAILABLE`, `PUBMED_RATE_LIMITED`, `PUBMED_SERVER_ERROR`, `PUBMED_INVALID_RESPONSE`, `PUBMED_RESPONSE_OVER_BOUND`, `GATEWAY_ERROR` (remote mode: the gateway answered non-200 or the request did not settle), or `CANCELLED`. One PubMed step gets at most one automatic retry, and only for a transport failure, a deadline, HTTP 429, or HTTP 5xx; a rejection, an unreadable body, or an over-bound response is never retried. A source removed after activation fails the affected call rather than silently reading something else.

The client view is the `taoluGbd` projection key. It folds the durable `tool/call` and `tool/result` events of this tool name, correlates them by call id, and serves the latest run plus a pending count. A call without a result is presented as `running` while the session runs and as `interrupted` once it does not; it is never presented as completed. Unmounting the plugin removes both the tool and the key.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and verifies; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability, because one deployment-configured workbook, one PubMed path through `ctx.web`, and one tool that consumes both evolve together. A general research-module registry is deferred until a second module needs a shared operation.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/workbook.ts`](src/workbook.ts) | Single-descriptor workbook read, row provenance, bilingual label split |
| [`src/match.ts`](src/match.ts) | Exact normalized matching over the workbook's labels |
| [`src/pubmed.ts`](src/pubmed.ts) | Search and article steps, the one retry owner, response bounds |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run outcome, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluGbd` fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelope and the failure-to-status mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |

### Data model

The workbook read opens the configured path once and makes every decision against that descriptor: its own stat supplies the version stamp and the size the byte bound is checked against, and the same descriptor is read. Retained rows carry their one-based sheet row number and bounded cells, so a dropped empty row never renumbers the rows that remain.

### Reading and matching rules

- A bilingual label `<Chinese>（<Latin>）` splits at the opening parenthesis whose preceding text is Han-only and whose following text carries Latin letters, so a subtype's own `(iNTS)` stays inside the Chinese part rather than truncating the Latin part.
- Matching is exact after normalization: a request reaches a row only when its normalized text equals the row's complete label, a language part, or a parenthesized abbreviation. Partial, prefix, and substring equality are excluded, so a subtype never inherits a broader row.
- The PubMed expression quotes the request as one literal scoped to title/abstract and conjoins a field-scoped GBD evidence term, so request text cannot change which records the search addresses.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Web capability](../../web/web/README.md) — the seam this package fetches through; it never opens its own client.
- [Session projection registry package](../../session/session-projection/) — the registry the `taoluGbd` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool schemas

#### What the model sees

The model sees the generated [`taolu_gbd_feasibility` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-gbd): one tool with a single required `diseaseOrTopic` string and no other parameter — no country, year, age, sex, metric, SQL, path, or URL field exists to fill. Its description states what the tool checks and what it never returns. The result text states the conclusion, the matched worksheet row with its sheet and row number, the PubMed request, each article read, and every limitation of the reading; the same facts travel as validated `meta` for the client, so no client parses the prose.

#### Token effect

The tool schema adds one property. A result's length follows the configured article and field bounds rather than the workbook size, and `no_match` returns no article text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **The configured workbook classifies diseases and risk factors only** — it holds no country, year, age, sex, incidence, mortality, or DALY dimension, so no run can report one.
- **`no_match` is a statement about this workbook** — a different spelling, translation, or a broader or narrower entry may still exist in the sheet, and the result says so.
- **PubMed verification is bounded and honestly scoped** — a titles-only reading, a count without an article, or an unavailable source yields `conditional` with the reason, never a claim of literature verification.
- **A pending call is not a finished one** — a call whose result never landed reads as `interrupted` in a session that is no longer running; only a durable result settles a run.
- **Mounted only where its services are composed** — without `tools`, `web`, and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a workbook read bounded by the byte limit it checks on the open descriptor, an exact-match decision that cannot fall back to a parent row, a single retry owner bounded to one automatic retry, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
