---
description: "Keyword lookup over the deployment's configured NHANES variable dictionary for deployments composing, configuring, or debugging the taolu_nhanes_dictionary_lookup tool and its taoluNhanesDictionary projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-nhanes-dictionary

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: which variable names the deployment's configured NHANES variable dictionary lists for a keyword. The model calls `taolu_nhanes_dictionary_lookup` with one keyword string; the result carries each match with its category, data module, bilingual descriptions, and surveyed population, the measured dictionary structure (field list, record count, distinct variable names, module count, file SHA-256), and the standing limitations. It never returns individual-level data, microdata, or any effect estimate — a variable dictionary is the only source it reads, and every result says so.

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

Mount the plugin where a session should be able to search the NHANES variable dictionary. All five local bounds are required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-nhanes-dictionary'
  config:
    gatewayUrl: ''            # empty keeps local mode; set to the taolu gateway base URL for gateway mode
    dataPath: /srv/taolu/assets/nhanes-variables.json
    maxFileBytes: 10485760
    maxRecords: 20000
    maxQueryChars: 200
    maxMatches: 500
    maxFieldChars: 4096
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `gatewayUrl` | no (default `''`) | Base URL of the taolu gateway serving `/api/nhanes/search`. Non-empty selects gateway mode: the keyword travels over HTTP and the dictionary never loads locally |
| `gatewayRequestTimeoutMs` | no (default `60000`) | Upper bound on one gateway-mode HTTP request |
| `dataPath` | yes | NHANES variable dictionary JSON, read in place and never copied. No machine or repository default exists; an unreadable file fails at activation |
| `maxFileBytes` | yes | Byte bound checked against the file before the read |
| `maxRecords` | yes | Record bound the dictionary must not exceed |
| `maxQueryChars` | yes | Character bound on one keyword string |
| `maxMatches` | yes | Match rows one call reports; the rest are counted in `matchCount` and flagged with `matchesTruncated` |
| `maxFieldChars` | yes | Characters retained from one field of one match row; cut fields are named in `truncatedFields` |

Activation also checks each bound against the ceiling the wire validation enforces, so a configuration cannot produce a payload the package's own validation would reject.

### Outcomes

| Status | Meaning |
|---|---|
| `completed` | The dictionary was read and the keyword hit at least one variable name (`matched` in the upstream envelope's vocabulary) |
| `no_match` | The dictionary was read and the keyword hit nothing; this is a statement about the dictionary, never a claim that a variable does not exist |
| `failed` | The run settled with a stable error code; no value is returned |
| `cancelled` | The caller aborted; a retry is a new call with a new call id |

Every successful result carries the standing limitations the upstream envelope derives from the measured structure, whatever its status: the dictionary carries no survey cycle, year, dataset file name, or CDC URL, so `matchCount` is a substring count over variable names and is never evidence that NHANES data for the query exists.

### Failures and recovery

Every failure carries a stable code: `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, `SOURCE_OVER_RECORDS`, `EMPTY_DICTIONARY`, `INVALID_DICTIONARY`, `INVALID_INPUT`, `GATEWAY_ERROR`, or `CANCELLED`. A dictionary that is missing, oversized, over its record bound, empty, or malformed fails the affected call with its code; a request that is empty or over its character bound fails with `INVALID_INPUT` before any file is read. Activation stats the configured file, so a deployment whose source cannot work fails at load.

The client view is the `taoluNhanesDictionary` projection key. It folds the durable `tool/call` and `tool/result` events of this tool name, correlates them by call id, and serves the latest run plus a pending count. A call without a result is presented as `running` while the session runs and as `interrupted` once it does not; it is never presented as completed. Unmounting the plugin removes both the tool and the key.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and searches; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability, because one deployment-configured dictionary file and one bounded lookup tool over it evolve together. The dictionary reader, matcher, and envelope assembly are `@deepseek-ai/dsh-nhanes-dictionary`'s; this package adds the cordis registration, the gateway-mode HTTP client, the durable envelope, and the projection. The capability invokes no model; in gateway mode its only network request is the one call to `/api/nhanes/search`.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run outcome, gateway client, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluNhanesDictionary` fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelope and the failure-to-status mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |
| [`src/config.ts`](src/config.ts) | Config schema, gateway-mode classification, bound re-checks |
| [`src/constants.ts`](src/constants.ts) | Tool name and envelope version, mirroring the upstream identity |

### Data model

Local mode delegates to the upstream `lookupNhanesVariables`, which reads the file in full on every call (so a replaced dictionary is read through its new bytes and SHA-256), enforces the byte and record bounds, requires exactly the seven known fields, and bounds every match field at `maxFieldChars`. Gateway mode issues one `GET {gatewayUrl}/api/nhanes/search?q=` with the encoded keyword; a 200 body is the same upstream envelope, and anything else is the stable `GATEWAY_ERROR`. Both paths convert the envelope once: upstream `matched` reads as `completed`, the conclusion is composed here, and the standing limitations travel unchanged onto `tool/result.meta`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [NHANES dictionary package](../nhanes-dictionary/) — the upstream reader, matcher, and standing limitations this tool composes.
- [Session projection registry package](../../session/session-projection/) — the registry the `taoluNhanesDictionary` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool schemas

#### What the model sees

The model sees the `taolu_nhanes_dictionary_lookup` schema: one tool with a single required `keyword` string and no other parameter. Its description states that the tool only searches the variable dictionary and never returns individual data, microdata, or effect estimates; every result text lists the matches with their module markers, the dictionary read report with the file's SHA-256, and the standing limitations, so the model never reads a match without its caveats.

#### Token effect

The tool schema adds one property. A result's length follows the configured `maxMatches` bound rather than the dictionary size, and `no_match` returns no match text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **`matchCount` is a substring count over variable names** — the dictionary carries no survey cycle, year, dataset file name, or CDC URL, so no result of this tool is evidence that NHANES data for the query exists; every result states this.
- **`no_match` is a statement about the dictionary** — a different spelling or a variable outside this dictionary may still exist, and the result states that a miss is not an existence claim.
- **Only the variable-name field is searched** — matching never touches the category, module, or description fields; that rule is the upstream package's and every result repeats it.
- **Gateway mode trusts the gateway's envelope** — a 200 body is read as the upstream lookup JSON and only its `tool`/`metaVersion` identity is checked, so a gateway that returns a stale-but-versioned envelope is indistinguishable from a fresh one here.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a dictionary read bounded by the byte limit it checks at activation, a match bound that counts what it cuts instead of truncating silently, per-field bounds that name the fields they cut, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
