---
description: "The terminal structured research-report tool for taolu multi-library research rounds: the model submits one report per round, and the validated envelope becomes the payload the client session card renders."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-research-report

English | [中文](README.zh.md)

## Summary

This package exposes one tool to the model, `taolu_research_report`: the terminal report of one taolu multi-library research round. After the model has settled the per-library research tools (`taolu_gbd_feasibility`, `taolu_literature_feasibility`, and their siblings), it submits the whole round here once; the validated report becomes the durable tool-result envelope (`tool/result.meta`) the client renders its session card from. The package is a pure validator: it reads no external source, holds no state, and derives no fact. Its only authorities are the report schema and the protocol bounds.

## Table of Contents

- [Use this package](#use-this-package)
- [The tool](#the-tool)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin where a Session should be able to close a multi-library research round with one report.

```yaml
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-research-report'
```

The package takes no configuration field: the library roster, the field bounds, and the serialized-envelope ceiling are protocol constants, not deployment tunables.

<a id="the-tool"></a>
## The tool

`taolu_research_report` accepts one report:

| Field | Required | Meaning |
|---|---|---|
| `topic` | yes | The research topic this round covers, 1..200 characters |
| `libraries` | yes | 1..8 per-library findings, at most one per library; the library name comes from the closed roster (`gbd`, `bibliometrics`, `geo`, `nhanes`, `mr`, `mimic`, `faers`, `tcga`) |
| `libraries[].status` | yes | `完成` \| `部分完成` \| `失败` \| `未执行` |
| `libraries[].evidenceCount` | yes | Evidence items this library contributed, 0..9999 |
| `libraries[].summary` | yes | What this library's research established, 1..500 characters |
| `libraries[].reason` | conditional | Required when the status is `失败` or `未执行`, at most 300 characters |
| `conclusion` | yes | The cross-library conclusion, 1..1000 characters |
| `limitations` | yes | What this round could not establish, 0..8 lines of at most 300 characters each; pass an empty array when the round left nothing unestablished |

Failures settle with a stable code: `INVALID_INPUT` (the report is outside its schema: a field bound, the status rule, the duplicate-library rule, or a blank reason) and `REPORT_OVER_BOUND` (the serialized envelope exceeds the 64 KiB protocol ceiling). A value the parameter schema itself rejects — an unknown library name, a wrong JSON type — settles earlier as the registry's `INVALID_ARGS`.

## Model Experience

### The report tool

#### What the model sees

The tool schema declares the field set and every enumeration, and the descriptions state the bounds the tool body enforces — the schema dialect carries no length or count keyword, so `parseReport` is the authority those bounds answer to. The description says that one call closes the round: one entry per library, a reason for every failed or not-executed library, and the cross-library conclusion with its limitations. The rendered text lists each library as `- gbd：完成，证据 12 条——<summary>`, adds a `原因：` line where the report carries one, and ends with the `限制：` block. The client session card renders the same data structurally from the persisted envelope.

#### Token effect

Arguments and rendered text are bounded by the field bounds: one call carries at most 8 libraries of 800 characters each plus the conclusion and limitations, so the model-visible text stays bounded well below the 64 KiB envelope ceiling.

#### KV Cache effect

The package registers no system-prompt section; mounting or unmounting it changes the tool catalog only.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

**Runtime invariant:** No companion is published. The tool owns no event sequence, registry relation, or mutable data relationship of its own: the report is validated once at the tool boundary and thereafter read through the persisted envelope, so no second observation can diverge from the first.

- **The host presenter renders the minimal generic card.** `presentCall` titles the pending card with the report topic and `presentResult` returns the minimal completed card; the structured report card is the client's, rendered from the persisted envelope, so the host adds no second rendering. The report card's shape belongs to the product surface, and host presenters stay pure.
- **The package ships no session projection.** The session card and the right-column research history are derived by the client package `@deepseek-ai/dsh-client-ui-taolu-research` from the tool events and the envelope, not here.
- **Preset mounting is a separate dispatch.** This package modifies no preset; mounting it in the four entries and extending their composition assertions belong to the wiring row of `RESEARCH-CARD-001`.
- **Recorded-session snapshots are deferred.** The top-level snapshot corpus carries no taolu case, and the taolu profile needs deployment-specific inputs (`TAOLU_*` data paths and a model key) that CI does not have. This increment's substitute evidence is the `entry-composition` composition test, the client component specs, and a real-session transcript; a snapshot case is a separate task.
