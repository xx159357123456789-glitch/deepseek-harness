---
description: "The FAERS adverse-event report-count signal precheck over a deployment-configured PostgreSQL source, for deployments composing or configuring taolu_faers_signal_precheck."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-faers

English | [中文](README.zh.md)

## Summary

This package exposes one deployment's FAERS PostgreSQL source to the model as a single tool, `taolu_faers_signal_precheck`: it prechecks a drug, indication, or preferred-term keyword and reports adverse-event report counts — the distinct reports a drug name matches and the report-count leaders among reactions, indications, or drugs. The database access is parameterized end to end, a source that cannot be reached fails instead of reporting zero, and every reading declares that report counts are neither incidence rates nor evidence of causation.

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

Mount the plugin where a Session should precheck FAERS report counts. Every bound is required, and the deployment names the credential prefix it injected, so a missing variable fails loudly instead of silently querying a neighboring database.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-faers'
  config:
    connectionEnvPrefix: FAERS_PG
    maxRows: 200
    maxQueryChars: 500
    requestTimeoutMs: 30000
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `connectionEnvPrefix` | yes | Prefix of the five environment variables carrying the FAERS PostgreSQL credentials: `HOST`, `PORT`, `USER`, `PASSWORD`, `DATABASE`. Only those five variables are read — there is no default host, no default port, and no fallback to any other prefix |
| `maxRows` | yes | Row bound one facet query may return, enforced server-side by a bound `LIMIT`, capped at 50 — the wire's per-family facet bound, so a wider limit would produce readings the record validation refuses |
| `maxQueryChars` | yes | Character bound on one search keyword, capped at 500 — the upstream keyword bound |
| `requestTimeoutMs` | yes | Cooperative deadline of one call covering connect, authentication, and every query, capped at 300000 ms — measured against a real FAERS source, where one common-drug `drug` mode call runs about 100 s |
| `gatewayUrl` | no | Empty (default) is local mode against the deployment's PostgreSQL; non-empty routes every call as `POST {gatewayUrl}/api/faers/search` whose JSON body carries `{ mode, query, filters? }`, reading no local credential |
| `gatewayRequestTimeoutMs` | no | Cooperative timeout of one gateway request in remote mode; default 60000 ms — raise it past `requestTimeoutMs` for slow filtered reads |

### Tools

| Tool | Mode | Returns |
|---|---|---|
| `taolu_faers_signal_precheck` | `drug` | The distinct reports whose drug name matches, plus the report-count leaders among reactions by preferred term and by system organ class. Accepts optional `filters` narrowing the counted population: `sex` (`Female`/`Male`), `ageMin`/`ageMax` (0–120), `years`, `countries`, `routes`, `doseForms` (case-insensitive lists), and `indication` (a substring keyword on the drug's indication terms). Filters in any other mode are refused with `INVALID_INPUT` |
| `taolu_faers_signal_precheck` | `disease` | The indications matching the keyword with their report counts |
| `taolu_faers_signal_precheck` | `reaction` | The drugs whose reports carry the preferred term with their report counts |

### Failures and recovery

Every failure carries a stable code. `CONFIGURATION` names the missing credential variables before any socket opens. `SOURCE_UNAVAILABLE` covers an unreachable endpoint, a rejected authentication, a server error, or a connection lost mid-reading — a call with this code carries no record at all. `INVALID_RESULT` marks a reading that fell outside the shape this package validates. `INVALID_INPUT` rejects a blank or over-long keyword. `TIMEOUT` settles a call whose deadline elapsed.

The three settlement states stay distinct by design: `SOURCE_UNAVAILABLE` (no reading — the source could not be reached), `no_match` (the source was reached, the queries succeeded, and nothing matched), and `completed` (rows came back). The upstream audit found a version of this tool that reported a failed connection as a successful zero-row result; that shape is structurally impossible here.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how a call reaches the database; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package adapts the upstream `taolu-business` FAERS pure logic — drug matching and report exploration validation — into one tool whose database access this package owns. What it does not own is the data: the `faers_raw` tables stay in the deployment's PostgreSQL, and no data file enters this repository.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/config.ts`](src/config.ts) | The required bounds and their ceilings, checked at activation |
| [`src/env.ts`](src/env.ts) | The only credential read: five variables under the configured prefix, no fallback |
| [`src/sql.ts`](src/sql.ts) | The parameterized statement plans: static text, keyword bytes only in bound values |
| [`src/postgres-client.ts`](src/postgres-client.ts) | The zero-dependency wire-protocol client: startup, cleartext/MD5/SCRAM-SHA-256 auth, extended query protocol |
| [`src/faers-drug-search.ts`](src/faers-drug-search.ts) | The adapted drug-search validation: source snapshots, keywords, timestamps |
| [`src/faers-report-exploration.ts`](src/faers-report-exploration.ts) | The adapted exploration validation: facet buckets and report counts |
| [`src/tool.ts`](src/tool.ts) | The tool schema, the run shape, the model-facing text, the presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluFaers` Session projection unit a client reads |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the durable record schema, and the projection schemas |
| [`src/errors.ts`](src/errors.ts) | The stable failure codes |

### Data access rules

- Statements are compile-time constants; every keyword-derived byte travels as a bound value through the extended query protocol, and the LIKE wildcards live in the bound value with the keyword's own `%`, `_`, and `\` escaped. Filtered drug-mode statements keep the same rule: every filter predicate is gated by its parameter being non-NULL (`$n IS NULL OR …`), array filters travel as one bound JSON document expanded server-side, and a `null` bind is encoded as length −1 — no value ever enters the statement text.
- The credential environment is read through the configured prefix alone. Error messages name variable names and server SQLSTATEs, never values, and the client redacts any server message that echoes the password.
- A settled record validates every reading — snapshot shape, bucket ceilings, label uniqueness, non-negative counts — before a field is published.
- Every settled conclusion and limitation block states that FAERS report counts are neither incidence rates nor evidence of causation.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [PubMed bibliometric feasibility tool](../tool-literature/README.md) — the sibling precheck tool in this group.
- [Scheme-answer tools](../tool-qa/README.md) — the sibling adapter whose run shape this package follows.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Adding a tool](../../../docs/cookbook/adding-a-tool.md) — the tool package conventions this package follows.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool surface

#### What the model sees

The model sees one tool, `taolu_faers_signal_precheck`, with two required parameters: `mode` (`drug`, `disease`, or `reaction`) and `query` (the keyword, at most the configured character bound). Each result text states the conclusion with the report-count disclaimer, the source locator and server version, the retrieval timestamp, the matched report count in drug mode, the non-empty facet families with their per-label counts, and the limitation lines; the same facts travel as validated `meta` on the durable result, so no client parses the prose. That record is what the right column's FAERS page folds through the `taoluFaers` projection key: a `no_match` settlement stays distinct from a failure, and a source that could not be reached settles as a failure rather than as a zero-row reading.

#### Token effect

One result carries at most `maxRows` buckets per facet family and at most four families, so its length follows the configured bounds rather than the size of the database; a failed call contributes a single error line with its stable code, and a `no_match` result is short regardless of the database's size.

#### KV Cache effect

Prefix-stable: the plugin registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what this package does not own.

- **Plaintext connections only** — the wire client performs no TLS handshake; a TLS-only deployment fails with `SOURCE_UNAVAILABLE`. The credentials stay on the deployment's network, but they are visible to anything that can observe it.
- **SCRAM-SHA-256, MD5, and cleartext authentication only** — a server demanding another SASL mechanism (or GSS/SSPI) fails the call; SCRAM iteration counts above 65536 are refused as a denial-of-service bound.
- **One keyword and one mode** — the upstream analysis-workbench filter exploration (age, sex, country, year, route, and dose-form refinement) is not ported; the precheck takes a keyword and reports facet leaders.
- **The `faers_raw` schema is the deployment's own contract** — the statements name `faers_raw.drug`, `faers_raw.reac`, `faers_raw.indi`, and `faers_raw.meddra_pt2soc`; a source with a different layout fails the affected calls with `SOURCE_UNAVAILABLE`.
- **Only the latest call is projected** — the `taoluFaers` key folds one `latest` run, so a page reads the most recent call and nothing about an earlier one; a history view would need a projection field for it.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The wire client is covered by a scripted loopback server in the package's own tests, including a server-side SCRAM verification; no real FAERS deployment is contacted by the suite.

</details>
