---
description: "Keyword search over the configured CHARLS and CLHLS variable dictionaries for deployments composing, configuring, or debugging the taolu_cohort_variable_search tool and its taoluCohortDictionary projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-cohort-dictionary

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: which variables of the CHARLS and CLHLS cohorts do the deployment's configured variable dictionaries list for a keyword. The model calls `taolu_cohort_variable_search` with one keyword string; the result carries each hit with its queue and source row, both dictionaries' read reports (entry count, text encoding, and SHA-256), and the standing license and evidence declarations. It never returns individual-level or microdata, effect estimates, or any evidence of its own — a variable dictionary is the only source it reads, and every result says so.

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

Mount the plugin where a session should be able to search the two cohort variable dictionaries. All five bounds are required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-cohort-dictionary'
  config:
    dataDir: /srv/taolu/assets/CLHLS-CHARLS
    maxFileBytes: 4194304
    maxRecords: 10000
    maxQueryChars: 200
    maxMatches: 20
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `dataDir` | yes | Directory holding the two dictionaries, read in place and never copied: `CHARLS.csv` (GBK) and `CLHLS.xlsx` (first worksheet). No machine or repository default exists; an unusable directory fails at activation |
| `maxFileBytes` | yes | Byte bound checked against each dictionary's open descriptor before the read |
| `maxRecords` | yes | Variable entries retained per dictionary; a dictionary declaring more is read bounded and the cut is reported |
| `maxQueryChars` | yes | Character bound on one keyword string |
| `maxMatches` | yes | Hits one call reports; the rest are counted in `totalMatches` and flagged with `truncated` |

Activation also checks each bound against the ceiling its reader enforces, so a configuration cannot produce a payload the package's own validation would reject.

### Outcomes

| Status | Meaning |
|---|---|
| `completed` | Both dictionaries were read and the keyword hit at least one variable |
| `no_match` | Both dictionaries were read and the keyword hit nothing; this is a statement about the dictionaries, never a claim that a variable does not exist |
| `failed` | The run settled with a stable error code; no value is returned |
| `cancelled` | The caller aborted; a retry is a new call with a new call id |

Every successful result carries the same three declarations in `limitations`, whatever its status: the CHARLS license declaration (commercial use and redistribution are forbidden; the product is used for presales and the data owner accepted the risk, REQ-W3-002 — this is not a legal conclusion), the CLHLS evidence-status declaration (the evidence matrix holds no registered CLHLS evidence, so the queue has a variable dictionary only), and the dictionary-only scope declaration (a hit states what the dictionaries list; a miss is not an existence claim).

### Failures and recovery

Every failure carries a stable code: `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, `INVALID_SOURCE`, `EMPTY_SOURCE`, `INVALID_INPUT`, or `CANCELLED`. A dictionary that is missing, oversized, or malformed fails the affected call with its code and names the file; a request that is empty or over its character bound fails with `INVALID_INPUT` before any file is read. Activation checks both dictionaries, so a deployment whose sources cannot work fails at load.

The client view is the `taoluCohortDictionary` projection key. It folds the durable `tool/call` and `tool/result` events of this tool name, correlates them by call id, and serves the latest run plus a pending count. A call without a result is presented as `running` while the session runs and as `interrupted` once it does not; it is never presented as completed. Unmounting the plugin removes both the tool and the key.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and searches; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability, because one deployment-configured dictionary directory and one local search tool over it evolve together. The capability is local and offline: it issues no network request and invokes no model, so it injects only `tools` and `sessionProjections`. One package covers both cohorts — the CHARLS and CLHLS dictionaries differ in format, not in contract, and both read through the same policy, identity, and declaration path.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/dictionary.ts`](src/dictionary.ts) | Single-descriptor reads, explicit GBK/UTF-8 decoding, CSV and worksheet parsing, SHA-256 identity |
| [`src/match.ts`](src/match.ts) | Normalized substring search with a counted reported-hit bound |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run outcome, the standing declarations, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluCohortDictionary` fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelope and the failure-to-status mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |

### Data model

Each dictionary read opens its file once and makes every decision against that descriptor: its own stat supplies the modification time and the size the byte bound is checked against, and the same descriptor is read. The read reports the file's SHA-256, byte size, encoding, and entry count; a hit carries its queue, source row number, and the digest of the dictionary it came from. A dropped blank line leaves a gap in `rowNumber` instead of renumbering the rows that follow.

### Reading and matching rules

- `CHARLS.csv` decodes as GBK; a leading UTF-8 byte-order mark switches the decode to UTF-8, and a BOM-less file that does not decode as its declared encoding is `INVALID_SOURCE` rather than a silent mojibake read.
- The CSV parser is RFC-4180-shaped: a quoted field keeps its embedded commas and doubled quotes, so the source's own quoted meanings parse as one field.
- Search is a normalized substring match over the variable name and the meaning, NFKC-folded and lowercased; hits are reported CHARLS-first, each in source order, and the count of everything the reported-hit bound cut stays in `totalMatches` and `truncated`.
- Both dictionaries are read on every call, so a source replaced between calls is read through its new bytes and reported through its new SHA-256.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Session projection registry package](../../session/session-projection/) — the registry the `taoluCohortDictionary` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool schemas

#### What the model sees

The model sees the generated [`taolu_cohort_variable_search` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-cohort-dictionary): one tool with a single required `keyword` string and no other parameter — no queue selector, path, URL, or SQL field exists to fill. Its description states what the tool searches and never returns, and every result text lists the hits with `[CHARLS]`/`[CLHLS]` queue markers, the dictionary read report with each file's SHA-256, and the license and evidence declarations in the limitations, so the model never reads a hit without its standing caveats.

#### Token effect

The tool schema adds one property. A result's length follows the configured `maxMatches` bound rather than the dictionary sizes, and `no_match` returns no hit text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **The CHARLS license forbids commercial use and redistribution** — this product is used for presales, the data owner accepted the risk (REQ-W3-002), and every result repeats that declaration; the platform never presents it as a settled legal conclusion.
- **CLHLS has no registered evidence** — the evidence matrix holds no CLHLS evidence (W0-B), so the queue contributes a variable dictionary only, and every result says so.
- **`no_match` is a statement about the dictionaries** — a different spelling, translation, or a variable outside these two dictionaries may still exist, and the result states that a miss is not an existence claim.
- **GBK decoding requires full ICU** — a Node build without the GBK decoding table fails the CHARLS read with `INVALID_SOURCE` instead of silently misreading it.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a dictionary read bounded by the byte limit it checks on the open descriptor, a hit bound that counts what it cuts instead of truncating silently, source row numbers that survive dropped blank lines, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
