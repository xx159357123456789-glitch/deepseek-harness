---
description: "TCGA clinical file-level availability for deployments composing, configuring, or debugging the taolu_tcga_availability tool and its taoluTcga projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-tcga

English | [中文](README.zh.md)

## Summary

This package answers one bounded question about a disease topic: which TCGA clinical workbooks the declared directory holds, how many clinical rows each matched file carries, and by which code or term each file name matched. The model calls `taolu_tcga_availability` with a topic; the run matches `.xlsx` file names against the disease code and alias-expanded terms, reporting file-level metadata only — never any patient-level row. Every result carries two statements: clinical access is user-authorized while this tool reports the smallest slice, and the privacy classification is restricted patient-level clinical data (user-confirmed 2026-10-14) — tools and interfaces emit file-level metadata and aggregate counts only, and no patient-level row leaves the interface, a report, or the deployment. An unreadable source throws a typed error, never a `no_match` result.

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

Mount the plugin where a session should judge whether the declared TCGA clinical directory already supports a topic before a scheme is planned. The one configuration field is required, so a deployment declares its own clinical data root; the real TCGA workbooks stay outside every repository and deployment image.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-tcga'
  config:
    dataDir: !!js process.env.TCGA_DATA_DIR
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `dataDir` | local mode | Directory whose first subdirectory holds the TCGA clinical `.xlsx` workbooks, read in place at call time; ignored when `gatewayUrl` is non-empty |
| `gatewayUrl` | no (default `''`) | Base URL of the deployment's `taolu-gateway` host plugin; empty selects local mode, non-empty routes every run through `<gatewayUrl>/api/tcga/availability?q=<topic>` |
| `gatewayRequestTimeoutMs` | no (default `60000`) | Request budget for one remote-mode call |

Activation checks the selected mode's values, so a blank root fails at load in local mode; remote mode checks only its request budget and reads no local TCGA path. Whether the root and its subdirectory currently exist is a source state that can change after activation, so it is reported at the call that needs it, with the stable `SOURCE_MISSING` code.

### Outcomes

| Outcome | Meaning |
|---|---|
| `matched` | At least one clinical file name matched; `matchCount` and `sources` cover every matched file, and `records` retains at most the first 12 |
| `no_match` | The directory was readable but no file name matched; this says nothing about TCGA itself |

Every record carries exactly four fixed values: the file name, the hardcoded `'Sheet 1'` worksheet label, the file's clinical row count, and the matching code (or the topic-match label when no code applied). Every `sources` entry carries the file's locator relative to the declared root, its modification time to second precision, and its clinical row count as `observedMatchCount`.

### Failures and recovery

Failures are thrown typed errors with stable codes, never settled results: `SOURCE_MISSING` when the declared root or its clinical subdirectory does not exist or cannot be read, `SOURCE_INVALID` when the subdirectory holds no usable `.xlsx` workbook or a matched file cannot be read, `INVALID_INPUT` when the topic is empty or normalizes to empty, and `GATEWAY_ERROR` (remote mode only) when the gateway answers a non-200 status or the request fails — network error, timeout, or non-JSON body. The abort signal is checked before anything else and once more before each matched file is read, so a cancelled call reads at most the files before it. The client view is the `taoluTcga` projection key, which folds the durable `tool/call` and `tool/result` events of this tool name and serves the latest run; a thrown failure keeps its stable code on the run, and a pending call in a Session that is no longer running presents as `interrupted`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and decides; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability: the in-place directory reader, the migrated file-matching kernel, and one tool that consumes both. The kernel is a 1:1 migration of the source `tcgaResult` semantics — directory discovery, OR matching by code or term, `rows.length - 1` row counting, the fixed four-key records, and the records-only truncation at 12 — with the source's three bare-`Error` states narrowed into the typed error vocabulary above.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation check, tool and projection registration |
| [`src/config.ts`](src/config.ts) | The config schema and the activation shape check |
| [`src/dictionary.ts`](src/dictionary.ts) | The minimal alias table, the TCGA code map, term derivation, and file-name matching |
| [`src/reader.ts`](src/reader.ts) | In-place discovery, row counting, and file stamping |
| [`src/result.ts`](src/result.ts) | Envelope construction, the statement rule, and the status mappings |
| [`src/tool.ts`](src/tool.ts) | Tool schema, the matched-file loop, model-facing text |
| [`src/projection.ts`](src/projection.ts) | The `taoluTcga` fold and the running/interrupted reading |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |
| [`src/constants.ts`](src/constants.ts) | The product rules: `MAX_RECORDS`, the `'Sheet 1'` literal, the four record keys, the two statements |

### Data model

One run performs exactly the reads the source performed: one root listing, one subdirectory listing, and one workbook read per matched file. The reader parses only the first worksheet of each workbook, because the row count is the only fact the content contributes; matching is by file name alone. Nothing is cached between calls — a directory that changes is answered from its current state — and no workbook content, only counts and names, ever reaches a result.

### Product rules

- The query terms are the normalized topic plus a known entry's English name and aliases, deduplicated; the minimal alias table covers the two breast-cancer entries the TCGA code map knows, including their Chinese aliases.
- A file name matches when the resolved disease code occurs in its upper-cased form, or when any query term occurs in it — substring semantics, as the source's.
- The two statements travel with every result as separate required fields, and the result text reproduces them verbatim; they are never merged into one causal sentence.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Session projection registry package](../../session/session-projection/) — the registry the `taoluTcga` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool surface

#### What the model sees

The model sees `taolu_tcga_availability`: one tool with a required `topic` string, whose result carries the settled `status` (`matched` or `no_match`), one record per retained file with the fixed four values, one source line per matched file with its row count, and the two statements beside the conclusion. A failure is a thrown error with the stable code `SOURCE_MISSING`, `SOURCE_INVALID`, or `INVALID_INPUT`, never a `no_match`-shaped value.

#### Token effect

The tool schema adds one property. A matched result's length follows the number of matched files for `sources` and the retained 12-record cap for `records`; a `no_match` result carries no record or source text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what the package does not do.

- **A matched-file count is not a feasible sample size** — `matchCount` counts files whose names matched, `observedMatchCount` counts rows per file, and neither is a sample size; the result text and the `tcga` skill both keep this qualifier.
- **Fully empty rows at the worksheet's tail are not counted, where the source counts them** — the reader drops the fully empty row elements at the tail of the worksheet, while the source under `defval: ''` counts them, so a workbook whose tail carries blank rows can count lower than the source's; interior fully empty rows are kept by both. Fixtures contain no blank rows, and a count from this package is `first worksheet rows minus header` on the rows the reader retained.
- **The `工作表` value is the source's hardcoded `'Sheet 1'` literal** — it is not a worksheet name the reader observed, and the first worksheet's real name is never read.
- **A `no_match` is a statement about the declared directory's file names** — it never claims that TCGA lacks the topic's data, and the result text states this.
- **The record data key set is closed at four** — the reader reads no clinical columns, so a workbook's patient-level fields cannot reach any result; the wire schema refuses a record with any fifth key.
- **Locators are relative to the declared root** — the source's locators were relative to a parent that contained `assets/GEO-TCGA`; this package's locators start at the configured `dataDir` itself, so a locator reads `<subdirectory>/<file>`.
- **The alias table is the minimal subset** — only the two breast-cancer entries the TCGA code map covers; other diseases match by their own topic text alone and carry the topic-match label.
- **Activation checks the configuration's shape only** — a root that appears, disappears, or changes after activation is answered from its current state at the call, which is why `SOURCE_MISSING` is a call-time error and not a load-time one.
- **Remote mode answers over the gateway's own scan semantics** — with `gatewayUrl` configured, matching is the gateway's single lowercase substring of the query, not this package's alias expansion plus disease-code match; a remote locator carries only the file name (no subdirectory segment); and the gateway reports at most 5 files, so `sources` (and `records`) can be shorter than `matchCount` on runs with more matches. `matchCount` stays complete, the result envelope is unchanged, and every gateway failure is a typed `GATEWAY_ERROR`.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This package migrates the `tcgaResult` path of `local-feasibility-provider.ts` into this repository's tool-package form. The deterministic kernel rules were carried over; the differences are deliberate. First, the source's module-level `rowCache` (no invalidation path) is not carried: every call lists and reads the declared directory in place, which is what a deployment-composed tool owes its callers. Second, the source's three bare-`Error` throws become the typed `SOURCE_MISSING`, `SOURCE_INVALID`, and `INVALID_INPUT` vocabulary, and none of them settles as a result. Third, the source's assessment strings narrow to the `matched`/`no_match` status pair. Fourth, the authorization and privacy-classification statements are new and ride every result as separate required fields; the constructor, the wire schema, and the specs each pin them. Fifth, the xlsx reading moves from the `xlsx` package to the workspace's existing `read-excel-file`, which is what introduces the empty-row deviation recorded above.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — no failure settled as a `no_match`, a record data object that carries exactly the four fixed keys, both statements present on every constructed result, and records truncated while `sources` and `matchCount` are not — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
