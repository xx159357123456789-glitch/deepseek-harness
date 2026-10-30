---
description: "PubMed bibliometric feasibility for deployments composing, configuring, or debugging the three taolu_literature_* tools and their taoluLit projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-literature

English | [中文](README.zh.md)

## Summary

This package measures PubMed volume and bibliometric coverage for a disease or research topic. Optional `taolu_literature_decompose_topic` drafts slots and `AND`/`OR`/`NOT` relations; `taolu_literature_expand_plan` assembles an expression from the model's per-slot English proposals and the user's structure; `taolu_literature_execute_query` measures the caller's expression verbatim. Results carry the rerunnable expression, volume, repetition pre-check, candidate articles, neighbouring topics, and a conclusion based on measured counts. The package reads neither full text nor citation counts.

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

Mount the plugin where a session should be able to judge a topic's literature before a scheme is planned. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-literature'
  config:
    pubmedApiKey: !!js process.env.NCBI_API_KEY ?? ''
    pubmedRequestTimeoutMs: 15000
    pubmedMaxTopArticles: 10
    pubmedMaxSimilarTopics: 3
    pubmedMaxTitleChars: 512
    pubmedMaxSourceChars: 256
    pubmedMaxResponseChars: 524288
    maxQueryChars: 300
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `pubmedBaseUrl` | no | E-utilities base URL; defaults to the NCBI endpoint |
| `pubmedApiKey` | no | Optional NCBI API key. It only raises the request rate limit and is never persisted: no expression, locator, metadata field, or message carries it, and the model-facing text states which rate mode the run used |
| `pubmedRequestTimeoutMs` | yes | Cooperative timeout of one PubMed request |
| `pubmedMaxRetries` | no | Automatic retries after a temporary failure; defaults to 1 and is capped at 1 |
| `pubmedMaxTopArticles` | yes | Candidate articles one run reads; capped at 10, the contract's article bound |
| `pubmedMaxSimilarTopics` | yes | Neighbouring topics one run measures; capped at 3 |
| `pubmedMaxTitleChars`, `pubmedMaxSourceChars` | yes | Per-field retention bounds for a candidate article |
| `pubmedMaxResponseChars` | yes | Character bound on one PubMed response body |
| `maxQueryChars` | yes | Character bound on the topic a drafting call carries; capped at 300 |

Activation also checks each bound against the ceiling its own reader and the durable schema enforce, so a configuration cannot produce a payload the package's own validation would reject.

### The three steps

The user owns the boolean structure; the model drafts it and relays it. The Web panel calls the measurement tool only after the user confirms its Query box; the tool itself accepts direct callers without a persisted approval token.

| Step | Tool | What it does | What it never does |
|---|---|---|---|
| Draft | `taolu_literature_decompose_topic` | Validates the topic, its term slots, and one operator fewer than the slots; trims them; records the draft | Search any source, or infer a relation from the wording |
| Expand | `taolu_literature_expand_plan` | Resolves every slot of the confirmed structure into English terms, applies `omit`, and assembles the expression | Rewrite the structure, change an operator, drop a slot, or search |
| Execute | `taolu_literature_execute_query` | Measures the expression the caller supplies and runs the bibliometric pipeline over it | Rewrite or re-plan the expression |

### Outcomes

| Outcome | Meaning |
|---|---|
| `completed` | The volume was measured, and the repetition pre-check is settled: the volume is below the threshold that asks for one, or the bibliometric expression was measured |
| `no_results` | PubMed answered the expression with no record at all; this states only that this source found nothing for this expression |
| `conditional` | The volume was measured but the repetition pre-check is unresolved |
| `failed` | The run settled with a stable error code; no value is returned |
| `cancelled` | The caller aborted; a retry is a new call with a new call id |

### Refusals of the drafting steps

The drafting and expansion tools correct nothing: an argument that breaks one of their rules is refused with a stable code naming the rule, and the model resends a corrected argument. The codes are `INVALID_TOPIC`, `TERMS_OUT_OF_BOUNDS`, `TERM_TOO_LONG`, `EMPTY_TERM_SLOT`, `DUPLICATE_TERM_SLOT`, `RELATIONS_LENGTH_MISMATCH`, and `EMPTY_TERM_GROUP`; the last one also names the slot it emptied. The relation vocabulary itself is enforced by the tool registry before the body runs, which reports `INVALID_ARGS`.

### Failures and recovery

Every PubMed failure carries a stable code: `INVALID_INPUT`, `PUBMED_UNAVAILABLE`, `PUBMED_RATE_LIMITED`, `PUBMED_SERVER_ERROR`, `PUBMED_INVALID_RESPONSE`, `PUBMED_RESPONSE_OVER_BOUND`, or `CANCELLED`. The codes are carried by `HarnessError`, so the tool registry attaches them to the result and the agent loop copies them onto the durable `tool/result` event; the projection reads them there to tell a cancelled run from a failed one. One PubMed step gets at most one automatic retry, and only for a transport failure, a deadline, HTTP 429, or HTTP 5xx; a rejection, an unreadable body, or an over-bound response is never retried.

The client view is the `taoluLit` projection key. It folds the durable `tool/call` and `tool/result` events of all three tool names and serves one segment per step — the recorded draft, the expansion plan, and the measured run — plus a pending count; each call's own arguments are read back from the event that carried them, so nothing it serves needs a second state source. A call without a result is presented as `running` while the session runs and as `interrupted` once it does not; it is never presented as completed. A session written before the split carries the historical tool name `taolu_literature_feasibility`, and its calls still fold into the run segment with every field they were written with. Unmounting the plugin removes the three tools and the key.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tools read and judge; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability, because one PubMed path through `ctx.web`, one set of product rules, and the three tools that consume both evolve together. A general research-module registry is deferred until a second module needs a shared operation.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/analyze.ts`](src/analyze.ts) | Draft normalization, curated resolution, `omit`, expression assembly, candidate seeds, coverage judgement |
| [`src/pubmed.ts`](src/pubmed.ts) | Search and summary steps, the one retry owner, response bounds |
| [`src/doi-verify.ts`](src/doi-verify.ts) | DOI verification and CrossRef citation lookup helpers, ported from the Open-Science literature-review kernel |
| [`src/tool.ts`](src/tool.ts) | The three tool schemas, the run outcome, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluLit` three-segment fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelopes and the failure-to-status mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the durable/wire validation schemas |
| [`src/constants.ts`](src/constants.ts) | The product rules: tool names, refusal codes, bibliometric terms, the threshold, the curated topic table |

### Data model

Every request goes through `ctx.web.fetch`; there is no second HTTP client. A count-only search asks for no identifier, the bibliometric search asks for at most `pubmedMaxTopArticles` identifiers in the same response that carries its count, and one summary request turns those identifiers into candidate articles. Each measured topic is one `esearch` of its own, issued one at a time so an unauthenticated deployment stays inside the source's request rate.

### Product rules

- The drafting step infers nothing from the words it is handed: it trims the topic and each slot, and refuses a blank or repeated slot rather than dropping it, because the relation array is positional and a dropped slot would silently re-pair operators the caller never paired. `relations` must carry exactly one operator fewer than `terms`.
- The expansion step resolves every slot of the structure the user confirmed from the current model's English proposal; an existing curated entry fills a slot only when no usable English proposal was supplied. The model is asked to keep every core concept of a compound slot and avoid broader or unrelated terms, but its proposals are not independently verified medical terminology; the user reviews them before searching. A term carrying Han text is never searchable and is dropped from the slot's expansions; a slot left with no usable English term is marked `unresolved`, and the plan then carries **no expression at all** — an expression that left the slot out would state a boolean structure the user never confirmed.
- `omit` removes expansion terms from within their slots only. Entries are trimmed and matched exactly and case-sensitively, repeated entries collapse, and the number and order of the slots and operators never change. An entry matching no expansion term is reported back in `unmatchedOmit` rather than swallowed, and a slot that loses every expansion term is refused with `EMPTY_TERM_GROUP` naming that slot instead of becoming an empty conjunct.
- The expression quotes and field-scopes every term as `"term"[Title/Abstract]`, alternates one slot's terms under `OR` inside a single group, and joins the groups strictly left-associatively under the confirmed operators, so three slots and two operators yield `((G1 op1 G2) op2 G3)`. A right-nested group such as `A OR (B AND C)` is not expressible; the user writes such an expression in the Query box and the execution step measures it unchanged.
- The volume expression is the confirmed expression itself. The repetition pre-check conjoins it with nine fixed bibliometric terms, and what it measures is **this topic's own bibliometric share**: of the records the volume expression returned, the fraction the bibliometric conjunction also matched. The compared object has therefore moved — the archived rule compared two topics' volumes through a ratio window and two coverage ratios, while this check reads one topic's proportion — and the archived ratio window's 1.3 upper bound is unreachable at this position, because a conjunction of the volume expression cannot match more records than the expression itself; it is deleted rather than carried as a dead bound. A share of at least 0.7 reads as a clear coverage and at least 0.3 as a possible one. `clear_coverage` states that a high share of this topic's records are bibliometric studies; it is **not** a confirmation that the topic is duplicated.
- The volume threshold of 300 results is the archived product rule: above it the run reads candidate articles and measures neighbouring topics, and at or below it the volume itself is the answer. The threshold, the nine terms, the curated table, and the two share bounds are product rules rather than deployment choices, so they are code constants a deployment cannot move.
- Candidate seeds come from the candidate articles' titles only: the archived reader also read each article's PubMed keywords, and this capability reads no keyword field. A seed that is, or contains, a bibliometric or generic research word is rejected, so a seed list never restates the search itself.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Web capability](../../web/web/README.md) — the seam this package fetches through; it never opens its own client.
- [Session projection registry package](../../session/session-projection/) — the registry the `taoluLit` unit registers against.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool schemas

#### What the model sees

The model sees the generated three schemas in the [tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-tool-literature): the drafting tool takes a topic, 1 to 8 term slots, and exactly one operator fewer than the slots; the expansion tool takes the same structure plus per-slot proposals and an optional `omit` list; the execution tool takes a topic, the confirmed expression, and an optional seed term. Each description states the model's own duty — draft and relay the structure, never derive the operators, and call the execution tool only after the user confirms — and the drafts and plans it produces state the left-associative parenthesis rule and the Query-box escape for a right-nested group. The execution result text states the conclusion, the expression and the request a planner can re-run, the source with its publication-date range and retrieval time, the measured volume, the coverage judgement, each candidate article, each neighbouring topic, the rate mode the run used, and every limitation; the same facts travel as validated `meta` for the client, so no client parses the prose.

#### Token effect

The three schemas together add a topic string, two arrays, and one optional array. A drafting or expansion result carries only the structure or the resolved terms, so neither spends tokens on a measurement. A run's length follows the configured article, topic, and field bounds rather than the source's size, and a run that read no candidate article returns no article text at all.

#### KV Cache effect

Prefix-stable: the plugin registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what the package does not do.

- **A count is not a verdict on duplication** — every result carries the limitation that a large volume or a close count is not sufficient evidence of duplication, and the conclusion states the two counts it rests on.
- **`no_results` is a statement about this source and expression** — it never claims that no such research exists, and the result says so.
- **The repetition pre-check reads one topic's share** — the fraction of the topic's own records that the bibliometric conjunction also matched, and that share is a risk hint rather than a duplicated/not-duplicated decision. A clear coverage states that a high share of the topic's records are bibliometric studies, not that the topic is duplicated.
- **The parenthesis rule is left-associative and cannot be widened** — `A OR (B AND C)` has no representation in the drafted structure, so such a request is hand-written in the Query box and measured verbatim. The rule is stated in the tool descriptions, where the model reads it.
- **An unresolved slot leaves the plan without an expression** — the plan reports the slot, its `unresolved` resolution, and a `null` query when neither an English proposal nor an existing curated fallback supplies a usable term. No Han text is sent to PubMed and the slot is never silently dropped; the user can correct the slot or hand-write an expression before confirmation.
- **A conditional result states where it stopped** — a below-threshold run states that the pre-check was never issued, and a run whose pre-check was issued but returned no result states that separately: the two facts never share one sentence. Both report `indeterminate` with a limitation saying the count was not measured. A run whose neighbouring-topic step had no seed term to scope reports that as `TRANSLATION_UNAVAILABLE` and an absent measurement, not as a finding about the topic.
- **Declared compromise: an unmeasured count is reported as `0`** — `duplicateCheck.totalResults` is frozen as a `number`, so a run that never performed the pre-check (a topic at or below the threshold) or never received its answer reports `0` there, and the accompanying limitation states which of those happened. A contract revision would express it as `number | null` or add a `performed` flag.
- **Declared compromise: a candidate without a title carries a placeholder** — when the source reports no title for a candidate article, the record uses `PubMed article <pmid>`; that text is not a title the source published, and it enters the durable `tool/result.meta` payload.
- **No extra model call in the tool** — the package never calls `ctx.llm`; the Session model submits one English proposal per slot and the existing curated table can fill a missing proposal. Proposed synonyms and MeSH labels are not independently verified; a missing English term leaves that slot unresolved instead of silently narrowing the expression.
- **A pending call is not a finished one** — a call whose result never landed reads as `interrupted` in a session that is no longer running; only a durable result settles a run.
- **Mounted only where its services are composed** — without `tools`, `web`, and `sessionProjections` the fiber stays pending and neither the tools nor the key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This package is a migration of the archived taolu literature provider (`taolu-integrations/src/literature-provider.ts` and `taolu-business/src/literature.ts`) into this repository's tool-package form. The rules were carried over; four differences from the archived implementation are deliberate. First, the archived reader read article abstracts and keywords through `efetch`, and this contract carries neither, so the summary step replaces `efetch` and candidate seeds come from titles alone. Second, the archived reader read its disease translations from a presales-runtime knowledge base that this repository does not contain, so [`src/constants.ts`](src/constants.ts) holds an explicit curated table instead. Third, the archived top-level check always reported at most `possible_coverage` while its per-candidate answers could report `clear_coverage`: the frozen `duplicateCheck.evidenceLevel` here carries all four values, and the quantity it reads is the topic's own bibliometric share rather than the archived per-candidate comparison of two topics' volumes. Fourth, the archived provider derived its expression from the request, and this capability measures the expression the user confirmed instead, which is what makes the drafting, expansion, and execution steps three tools rather than one.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — one retry owner bounded to one automatic retry, a structure whose relations always pair its slots, an `omit` that never changes the slot count, an expression assembled once from the confirmed structure, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
