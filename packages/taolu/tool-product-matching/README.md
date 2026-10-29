---
description: "The taolu_product_match tool: matches one client profile against the compiled product-matching decision tree and relays the library's recommendations and fund path verbatim, for deployments composing the pre-sales judgment layer."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-product-matching

English | [中文](README.zh.md)

## Summary

This package exposes one tool to the model, `taolu_product_match`: it takes one client profile (the pre-sales form's tag-like answers), runs the deterministic decision tree of `@deepseek-ai/dsh-product-matching` over the compiled-in catalogue, and settles with the library's output verbatim — product recommendations with their quotations, reasons, deliverables, selling points, constraints, and capability tags, plus the fund-application path proposed for the profile's role. The tool never rewrites, completes, or invents a recommendation: the manual-review fallback settles as the `manual_review` status, stated as a hand-off. The package is a pure relay: no external source, no state, no configuration.

## Table of Contents

- [Use this package](#use-this-package)
- [The tool](#the-tool)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin where a Session should be able to match a client profile to a product recommendation.

```yaml
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-product-matching'
```

The package takes no configuration field: the product catalogue and fund rules compile into `@deepseek-ai/dsh-product-matching` (its upstream YAML loader is deliberately not ported), so there is no directory path to point at, and the field bounds are protocol constants, not deployment tunables.

<a id="the-tool"></a>
## The tool

`taolu_product_match` accepts one `profile` object mirroring the library's `ClientProfile` contract field by field:

| Field | Required | Meaning |
|---|---|---|
| `role` | yes | Client role, such as `临床医生`, `在校老师`, `硕士在读`, `博士在读`, `其他` |
| `disease` | yes | Disease under study, in Chinese |
| `goal` | yes | Core goal, such as `发文`, `毕业`, `晋升`, `课题申报`, `学技能`, `迷茫` |
| `data_situation` | yes | Data situation, such as `有测序数据`, `有临床数据`, `无数据` |
| `budget` | yes | Budget range |
| `timeline` | yes | Timeline milestone, such as `3个月内`, `半年内`, `1年内`, `1年以上` |
| 40 optional fields | no | Every later `ClientProfile` field (`experiment_condition` through `snowball_routes`); an absent field means the upstream default (`''`, or `null` for `grant_deadline_days`), never "unknown" |

The field set and the per-field bounds live in `src/wire.ts` (`profileSchema`): tag-like fields carry at most 256 characters, free-text and multi-select fields at most 2048, and `grant_deadline_days` is an integer from 0 to 36,500 or `null`. A key the contract does not declare is rejected, so a profile field added upstream fails loudly here until the schema learns it.

### Outcomes

| Status | Meaning |
|---|---|
| `matched` | The tree recommended at least one product; `matches` carries the primary recommendation and its alternatives with the library's wording verbatim |
| `manual_review` | Every match is the manual-research-review fallback; the profile goes to a human researcher. This is a hand-off, never a claim that no product fits |

Every result also carries `fund_path` (the fund categories proposed for the profile's role, each with its verbatim eligibility conditions for manual confirmation) and `limitations` (the standing boundary statements: quotations follow the business owner's updates, unfilled fields join the tree as the upstream defaults, fund conditions defer to the official notice of the year).

### Failures and recovery

Failures settle with a stable code: `INVALID_INPUT` (the profile is outside its schema: a wrong type, an over-bound field, or an unknown key). A value the parameter schema itself rejects — a missing required field, a wrong JSON type at the structure level — settles earlier as the registry's `INVALID_ARGS`.

-----

<a id="model-experience"></a>
## Model Experience

### The product-match tool

#### What the model sees

The model sees one `taolu_product_match` schema with a single required `profile` object; the property descriptions name the enumerated answers (in the upstream Chinese wording) and state the character bounds the tool body enforces. The tool description states that every recommendation text comes from the product-matching library verbatim, that a `manual_review` settlement hands the profile to a human researcher instead of inventing a recommendation, and that the tool makes no commercial commitment. The rendered text prints the status, each match with its quotation, reason, deliverable, selling point, constraint, and capability tags, the role's fund path with its eligibility conditions, and the limitations; the same fields travel as validated `meta` on the durable tool result.

#### Token effect

The schema adds one object parameter whose properties are short tags; the 40 optional properties need not be sent at all. A result is bounded by the protocol constants: at most 8 matches, 5 fund categories, and 8 limitation lines, each field character-bounded, far below any context concern.

#### KV Cache effect

The package registers no system-prompt section; mounting or unmounting it changes the tool catalog only.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The catalogue and fund rules are a compile-time snapshot of the library** — quotations, package scopes, and commercial commitments follow the business owner's updates; this tool relays the snapshot and never invents or tracks changes, and every result's first limitation says so.
- **The relevance boundary stays with the library** — `relevantProductIds`/`productRelevanceReason` (which products a customer report should show) are not part of this tool's result; the report layer can call the library directly when it needs them.
- **The package ships no session projection** — no client page folds product matches today; the durable envelope on `tool/result.meta` is the only artifact, and a projection belongs to the card that renders it.
- **Preset mounting is a separate dispatch** — this package modifies no preset; mounting it in the four entries and extending their composition assertions belong to the wiring rows of `JUDGE-WIRE-001`.

**Runtime invariant:** No companion is published. The tool owns no event sequence, registry relation, or mutable data relationship of its own: the profile is validated once at the tool boundary and the deterministic tree computes the same result for the same profile, so no second observation can diverge from the first.
