---
description: "A read-only MIMIC-IV cohort feasibility precheck with a monotonic count funnel, field availability, and hashed knowledge-base provenance for deployments composing, configuring, or debugging the taolu_mimic_cohort_feasibility tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-mimic

English | [中文](README.zh.md)

## Summary

This package answers one bounded presales question: does a named cohort definition leave enough subjects on the deployment's configured MIMIC-IV source. The model calls `taolu_mimic_cohort_feasibility` with one cohort definition; the run opens one read-only transaction, probes the fields the definition depends on, and only then executes one parameterized aggregate statement whose per-step counts form a monotonic funnel. The result carries the funnel, the field availability, and the SHA-256 provenance of the knowledge-base files it read. It never returns patient-level rows, and a step whose filter did not run is reported as unexecuted — never as a zero-exclusion success.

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

Mount the plugin where a session should be able to precheck MIMIC cohort feasibility. Every field is required, so a deployment states its own source identity, knowledge-base locations, encryption choice, and bounds rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-mimic'
  config:
    connectionEnvPrefix: MIMIC_PG
    sourceId: mimic-local
    sourceLocator: mimic://configured-source
    sourceVersion: MIMIC-IV 3.0
    icdCodesPath: /srv/taolu/assets/mimic/icd_codes.json
    sqlTemplateDir: /srv/taolu/assets/SQL代码
    sslMode: require
    connectTimeoutMs: 5000
    statementTimeoutMs: 30000
    maxConcurrentCalls: 2
    maxIcdCodesBytes: 33554432
    maxIcdDiseaseNames: 256
    maxSqlTemplateFiles: 32
    maxSqlTemplateBytes: 1048576
```

The connection itself is never configured: at call time the package reads `MIMIC_PG_HOST`, `MIMIC_PG_PORT`, `MIMIC_PG_USER`, `MIMIC_PG_PASSWORD`, and `MIMIC_PG_DATABASE` (or the same names under another `connectionEnvPrefix`) from the process environment. No host, user, password, or database name exists in this repository, and a missing variable fails the call with `CONFIGURATION` naming the variable.

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `connectionEnvPrefix` | yes | Environment variable prefix the connection is read from; must match `^[A-Z][A-Z0-9_]{0,31}$` |
| `sourceId`, `sourceLocator`, `sourceVersion` | yes | The source identity every result records |
| `icdCodesPath` | yes | The ICD code list, read in place at call time |
| `sqlTemplateDir` | yes | The SQL query template directory, read in place at call time |
| `sslMode` | yes | `disable`, or `require` — encryption without server identity verification |
| `connectTimeoutMs` | yes | Cooperative timeout of one connection attempt, at most 60,000 |
| `statementTimeoutMs` | yes | Server-side statement timeout applied to every statement, 1,000..300,000 |
| `maxConcurrentCalls` | yes | Concurrent runs one mounted plugin executes, at most 4; further calls fail with `SOURCE_UNAVAILABLE` |
| `maxIcdCodesBytes` | yes | Upper bound on the configured ICD list size in bytes |
| `maxIcdDiseaseNames` | yes | Upper bound on disease names retained from the ICD list |
| `maxSqlTemplateFiles`, `maxSqlTemplateBytes` | yes | Template count and per-file byte bounds one snapshot may hash |

Activation re-checks each bound against its ceiling, so a mistyped value fails at load instead of inside a model call.

### Outcomes

| Status | Meaning |
|---|---|
| `observed` | Every funnel step executed; the counts are monotonically non-increasing and `finalCount` carries the last one. A count of zero is this status with a `not_met` verdict — an observation, not a failure |
| `incomplete_source` | Explicit degradation: at least one required field is missing on the source, so the funnel statement never ran, every step is reported `executed: false`, and the verdict is `unable_to_determine` |
| `failed` | The run settled with a stable error code; no value is returned |
| `cancelled` | The caller aborted; a retry is a new call with a new call id |

### Failures and recovery

Every failure carries a stable code: `CONFIGURATION`, `INVALID_INPUT`, `INVALID_RESULT`, `KNOWLEDGE_BASE_UNAVAILABLE`, `SOURCE_OVER_BOUND`, `SOURCE_UNAVAILABLE`, `TIMEOUT`, or `CANCELLED`. A statement failure is a thrown error, so a failed filter can never be presented as a funnel step; `TIMEOUT` marks the server-side statement timeout (`57014`). The funnel itself is checked twice — where the rows are aggregated and where the result is narrowed — and any violation, including a rising count, is `INVALID_RESULT` rather than a clamp.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and counts; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The business logic is ported from the taolu owner modules (`mimic-cohort-count.ts`, `mimic-cohort-feasibility.ts`, `mimic-baseline.ts`), which are the single implementation owner of the funnel semantics, the feasibility threshold, the definition hash, and the aggregate-only baseline contract. The workspace carries no PostgreSQL driver and this package may add none, so the connection is the package's own minimal protocol-3.0 client: SSL negotiation, cleartext/MD5/SCRAM-SHA-256 authentication (server signature verified), and the extended query protocol, so every statement is parameterized and values are never interpolated.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/contracts.ts`](src/contracts.ts) | Cohort definition parsing, the 1,000 threshold verdict, the definition hash |
| [`src/query.ts`](src/query.ts) | The bounded, parameterized, aggregate-only count statement |
| [`src/funnel.ts`](src/funnel.ts) | The `executed`-discriminated funnel steps and their narrowing |
| [`src/availability.ts`](src/availability.ts) | Required-field derivation and the catalog probes |
| [`src/pg-client.ts`](src/pg-client.ts) | The zero-dependency read-only PostgreSQL client |
| [`src/source.ts`](src/source.ts) | One read-only session: connect, `READ ONLY` transaction, statement timeout |
| [`src/knowledge-base.ts`](src/knowledge-base.ts) | In-place knowledge-base reads and their SHA-256 snapshot |
| [`src/baseline.ts`](src/baseline.ts) | The ported baseline contract for the follow-up analysis stage |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run order, concurrency gate, output schema |
| [`src/result.ts`](src/result.ts) | The model-facing text of one result, and the durable envelope one settled call persists |
| [`src/projection.ts`](src/projection.ts) | The `taoluMimic` Session projection unit a client reads |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the durable presentation envelope, and the projection schemas |
| [`src/config.ts`](src/config.ts) | The required configuration schema and activation bounds |
| [`src/errors.ts`](src/errors.ts) | The one stable error type and its codes |

### The funnel rules

- The count statement is one CTE chain whose final rows are per-step `COUNT(DISTINCT subject_id)` values ordered by `step_index`: either every step executes or the statement fails.
- A step is a discriminated union on `executed`. Only an executed step has `count` and `excluded` fields; an unexecuted step has no count to report. The row aggregation and the result narrowing both reject an increasing count, a missing step, or an `excluded` that is not the exact prior difference.
- The feasibility verdict is `met` only when `finalCount` is strictly greater than 1,000; an unavailable count is `unable_to_determine` and never a negative verdict.

### Zero patient rows

The package imports no membership query and builds none: the only statements it can run are the availability probes and the count statement, and the result narrowing rejects any field the aggregate envelope does not declare, so a patient-level payload cannot reach a result by accident.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool surface

#### What the model sees

The model sees `taolu_mimic_cohort_feasibility`: one tool with three required parameters — `cohortId`, `basePopulation` (`icu` or `hospital`), and the ordered `criteria` list — and no host, credential, path, or SQL field exists to fill. Its description states that the pre-check counts the funnel step by step inside a read-only transaction, reports the availability of the fields the definition needs, and attaches the knowledge-base files' SHA-256 provenance. The result text states the status and verdict, the per-step funnel with its `executed` semantics, the field availability report, the consulted-file fingerprints, the standing statement that a reported count is not a qualified sample size, and the limitations; an `incomplete_source` run reports every step as unexecuted rather than as a zero exclusion. A settled call also persists an aggregate envelope on the durable result — the funnel, the verdict with its fixed threshold, the source identity, the observation time, and the limitations — which is the value the right column's MIMIC page folds through the `taoluMimic` projection key; the envelope drops the knowledge-base snapshot, the field-availability report, and the definition hash, which stay on the tool value, and no field of it can carry a patient-level row.

#### Token effect

The tool schema adds three properties. A result's length follows the submitted criteria and the configured `maxIcdDiseaseNames`, `maxSqlTemplateFiles`, and `maxSqlTemplateBytes` bounds rather than the size of the MIMIC source, and a run that never executed the count statement carries no funnel counts at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what this package does not own.

- **A report count is not a qualified sample size** — every result states this, and no run of this capability can promise it.
- **Field availability is catalog existence only** — the probe answers whether a table or column exists; it says nothing about that field's completeness inside the cohort.
- **`sslMode: require` encrypts without verifying the server identity** — a deployment that needs identity verification must front the source with a tunnel it controls; no CA configuration exists in this package.
- **SCRAM passwords are hashed as UTF-8 without `saslprep`** — a deployment whose password uses composed Unicode forms must keep one stable form.
- **The baseline contract has no tool surface yet** — `parseMimicBaselineResult` is exported for the follow-up analysis stage and is not called by the presales tool.
- **The connection is exercised against scripted sockets, not a live MIMIC source** — the specs prove the protocol conversations; a live source check is a deployment concern with real credentials injected by the environment.
- **A result stored before this release carries no envelope** — the MIMIC page folds the aggregate envelope the tool persists from this release on; an older record, and a nested call the registry never projects, fold as a legacy record, and the page states that instead of presenting a reading.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The connection specs script a fake duplex server instead of a database, so the full protocol conversations run keyless and offline; `openMimicReadOnlySource` and the tool's `withSource` seam are the two injection points the specs use.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a funnel that cannot report an unexecuted step as a count, a monotonicity violation that throws instead of clamping, a statement path that cannot interpolate a cohort value, and a result that cannot carry a patient-level field — are asserted by this package's tests.
