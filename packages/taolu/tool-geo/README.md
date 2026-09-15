---
description: "GEO dataset sample-structure feasibility for deployments composing, configuring, or debugging the taolu_geo_feasibility tool and its taoluGeo projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-geo

English | [中文](README.zh.md)

## Summary

This package answers one bounded question about a GEO series: how many samples it has, which characteristics field separates the experimental groups, and how many samples each group holds. The model calls `taolu_geo_feasibility` with a `GSE` accession; the run reads the series-matrix metadata from NCBI, stops before the expression table, and reports the group structure with keyword-derived control/disease roles. A result that measured nothing names its own state — the address had no matrix, the request did not complete, the content was unreadable, or a configured bound refused it — and none of those states is shaped like a sample structure.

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

Mount the plugin where a session should judge a GEO series' sample structure before a scheme is planned. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-geo'
  config:
    ncbiEmail: !!js process.env.NCBI_CONTACT_EMAIL
    requestTimeoutMs: 15000
    cacheTtlMs: 604800000
    maxSamples: 5000
    maxMatrixBytes: 33554432
    userAgent: 'DSH-Tool-Geo'
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `ncbiEmail` | yes | Contact address sent with every request, as the source asks |
| `requestTimeoutMs` | yes | Cooperative timeout of one outbound request; capped at 120000 |
| `cacheTtlMs` | yes | Lifetime of one in-process cache entry; capped at 30 days |
| `maxSamples` | yes | Sample entries one run reads; capped at 5000, the durable schema's bound |
| `maxMatrixBytes` | yes | Bytes one response may transfer, compressed and inflated alike; capped at 64 MiB |
| `userAgent` | yes | User-agent token, sent with the contact address as the request identity |

Activation also checks each bound against the ceiling its own reader enforces, so a configuration cannot produce a request or a payload the package's own validation would reject.

### Outcomes

| Outcome | Meaning |
|---|---|
| `mapped` | The series matrix was read and parsed; `totalSamples` is at least 1, because a matrix without sample rows is a `parseError` |
| `notFound` | GEO answered HTTP 404 for the queried matrix address; a statement about that address only |
| `networkError` | The request did not complete: a timeout, a connection failure, or another non-2xx answer; retryable |
| `parseError` | Content arrived but is not a readable gzip series matrix |
| `limitExceeded` | Content arrived but exceeded the configured `maxSamples` or `maxMatrixBytes` bound |

A mapped result carries `totalSamples`, the selected `groupingKey`, each group with its count and keyword-derived role, and each sample's label, role, title, and source name. A result that measured nothing carries `detail` and none of those fields, so no failure path is shaped like a sample structure, and no failure is ever reported as zero samples.

### Failures and recovery

Source failures are settled results, not thrown errors: the outcome field distinguishes them, and the model-facing text states what each does not mean — a `notFound` never reads as "the dataset does not exist". Failures are never cached, so a retry after a transient failure reaches the source again. A malformed `gseId` (it must match `^GSE\d+$`) or `gplId` (`^GPL\d+$`) is rejected before any request is issued and settles as an error with the stable code `INVALID_INPUT`; caller cancellation settles as an abort. The client view is the `taoluGeo` projection key, which folds the durable `tool/call` and `tool/result` events of this tool name and serves the latest run; a settled source failure keeps its outcome on the run and presents as `unavailable`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and decides; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability: one bounded series-matrix reader, the deterministic grouping kernel, and one tool that consumes both. The reader speaks directly to the two allowlisted NCBI origins because the matrix is a gzip binary, which the `ctx.web` seam does not carry; every request is allowlist-checked, deadline-fused, and byte-bounded in this package.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/matrix.ts`](src/matrix.ts) | URL construction, the allowlist, the bounded gzip reader, the grouping parser |
| [`src/cache.ts`](src/cache.ts) | The MD5-keyed, TTL-expiring in-process mapping cache |
| [`src/tool.ts`](src/tool.ts) | Tool schema, the fetch sequence, the outcome union, model-facing text |
| [`src/projection.ts`](src/projection.ts) | The `taoluGeo` fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelope and the status mappings |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |
| [`src/constants.ts`](src/constants.ts) | The product rules: control indicators, the grouping window, the allowlist |

### Data model

One run issues at most three reads: the platform-free series matrix first; then, when the query states a platform and that answer was a 404, the platform's file; then, when that also missed, the matrix directory listing to discover platform files. The gzip reader inflates stream-wise, enforces the compressed and the inflated byte bounds chunk-wise, and cuts the transfer at `!series_matrix_table_begin`, so the expression table behind the marker is never downloaded. Only mapped results enter the cache; the cache key is the MD5 of the requested accessions, exactly the archived kernel's derivation.

### Product rules

- The grouping key is the characteristics field whose distinct values best separate the samples: among the keys with 2 to 20 distinct non-empty values, prefer keys whose values contain a control indicator, then the cardinality closest to 3, then the earlier row. This is the archived kernel's heuristic, carried over.
- A group's role is `control` when its label contains any control indicator (`normal`, `healthy`, `对照`, …) and `disease` otherwise; a sample with no label carries the empty role. **The roles are keyword hints, never clinical groups.**
- Raw per-sample characteristics never reach any result field: the parser reads them only to derive the grouping label, and the result carries the label, role, title, and source name.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Session projection registry package](../../session/session-projection/) — the registry the `taoluGeo` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool surface

#### What the model sees

The model sees `taolu_geo_feasibility`: one tool with a required `gseId` string and an optional `gplId`, whose result union gives a `mapped` arm carrying the sample structure and one arm per failure state, each naming what happened and what it does not mean.

#### Token effect

The tool schema adds two properties. A mapped result's length follows the configured sample bound rather than the source's size, and a result that measured nothing carries no sample text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what the package does not do.

- **A `notFound` is a statement about the queried address** — it never claims that the dataset does not exist, was withdrawn, or has no samples, and the result text states this.
- **The role labels are the archived kernel's keyword heuristic** — a label that merely contains an indicator word reads as `control` (substring semantics included), so the roles are risk hints for a human to check, not clinical groupings.
- **The cache is process-lifetime memory** — the archived kernel's on-disk cache is not carried: a restart re-downloads, a hit answers with the original retrieval instant, and the key uses the requested accessions, so a discovered platform's file is cached under the bare `GSE` key as the archived kernel did.
- **The package reads metadata only** — no expression values, no supplementary files, and no raw per-sample characteristics; only the derived grouping label, role, title, and source name leave the parser.
- **The transport is a package-owned bounded fetch** — the `ctx.web` seam decodes bodies as text and cannot carry the gzip matrix, so this package issues its own requests against the two allowlisted NCBI origins; the inflated byte bound is enforced chunk-wise during inflation, and both byte bounds are protocol ceilings a deployment configures under.
- **A multi-platform series reports one platform** — the requested platform when the directory lists it, else the first listed file; the platforms are never merged, and the result names the one it read.
- **A pending call is not a finished one** — a call whose result never landed reads as `interrupted` in a session that is no longer running; only a durable result settles a run.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This package migrates the archived GEOAI kernel (`geo_sample_mapper.py` and `matrix_cache.py`) into this repository's tool-package form. The deterministic parser rules were carried over; the differences are deliberate. First, the archived reader's `except Exception: return []` reported network failures as "no matrix file"; this capability carries a closed outcome union — `notFound` is HTTP 404 only, transport and non-2xx answers are `networkError`, unreadable content is `parseError`, and configured-bound refusals are `limitExceeded` — and a failed directory read can no longer become a false `notFound`. Second, the archived tool host validated no accessions; here a malformed `gseId` or `gplId` is refused before any request is issued. Third, the archived output carried every raw characteristics value; this capability drops them and keeps only the derived grouping label and role beside the title and source name. Fourth, an unlabeled group carries the empty role where the archived kernel labeled it `disease`. Fifth, the archived on-disk cache becomes an in-process, bounded, TTL-expiring cache, because this package has no configurable cache directory and hidden defaults are not configurable bounds.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — no failure path shaped like a sample structure, a malformed accession that never reaches the transport, every request allowlist-checked at the operation that issues it, a cache that never retains a failure, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
