---
description: "The scheme-answer tools over a deployment's qa-service checkout for deployments composing, configuring, or debugging qa_answer, qa_triage, qa_phenotype_source, qa_knowledge, and the taoluQa projection."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-qa

English | [中文](README.zh.md)

## Summary

This package exposes one deployment's scheme-answer service to the model as four tools: `qa_answer` reads a scheme document or question and answers what an approved knowledge entry covers while routing the rest, `qa_triage` classifies one question into the service's seven types, `qa_phenotype_source` resolves a phenotype's reference sources to PMIDs, and `qa_knowledge` lists the approved entries the service answers from. Each tool is one existing endpoint's function behind a validated boundary; none classifies, retrieves, gates, or assembles an answer of its own. The service's knowledge, rules, and data never enter this repository.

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

Mount the plugin where a Session should be able to answer scheme questions from the deployment's own service. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-qa'
  config:
    qaServiceRoot: /srv/taolu/qa-service
    maxTextChars: 30000
    maxAnswerItems: 64
    maxKnowledgeEntries: 256
    maxPmids: 128
    maxFieldChars: 4096
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `qaServiceRoot` | yes | Directory of the qa-service checkout whose `src` modules this plugin loads. No machine or repository default exists; an unusable path fails at activation |
| `maxTextChars` | yes | Character bound on one request text. Capped at the service's own `MAX_TEXT_LENGTH`, the bound its HTTP endpoints apply to the same functions |
| `maxAnswerItems` | yes | Answer items one `qa_answer` result retains; the counts keep the service's true totals and the record states the cut |
| `maxKnowledgeEntries` | yes | Entries one `qa_knowledge` result retains, under the same truncation rule |
| `maxPmids` | yes | PMIDs one `qa_phenotype_source` answer may resolve. A longer answer fails with `PMID_OVER_BOUND` rather than returning a shortened list |
| `maxFieldChars` | yes | Characters retained from one field, lowered by the protocol ceiling that field's schema declares |
| `maxAnswerFileBytes` | yes | Byte bound on one scheme file a `qa_answer` call reads. Checked before the file is opened, so an oversized file never enters a request text |

Activation also checks each bound against the ceiling its own reader and schema enforce, so a configuration cannot produce a payload the package's own validation would reject. The checkout must carry `src/docx.ts` as well, because `qa_answer` reads docx material through the service's own zero-dependency reader; a checkout without it fails at activation under `SERVICE_ROOT_MISSING`.

### Tools

| Tool | Service function | Returns |
|---|---|---|
| `qa_answer` | `src/answer.ts` `answerPackage` (+ `src/docx.ts` `readDocx` for docx files) | One item per extracted question: its outcome, the answer draft or the routing target and reason, the boundary and advisory lines that apply, and the entry ids behind it |
| `qa_triage` | `src/triage.ts` `triage` | The seven-type classification, its next action, its checklist, and any scheme-check finding |
| `qa_phenotype_source` | `src/phenotype.ts` `phenotypeSource` | The PMIDs of the references that resolved to exactly one article, and nothing else |
| `qa_knowledge` | `src/server.ts` `revisionOf` + `src/store.ts` `listPublicEntries` | The approved entries and the revision of the knowledge file they were read from |

`qa_answer` takes the material two ways: `text` for a pasted scheme or question list, and `files` for saved scheme-file paths (at most 16 per call). Files merge in order under a numbered header, then the pasted text, into the one request text the service extracts the questions from — so a caller that uploaded a docx states its saved path instead of restating the document. Only `.docx`, `.txt`, and `.md` are read; a docx contributes its body paragraphs, its comments with their authors and annotated paragraphs, and its footnotes, headers, and footers, which is where a customer's questions often are.

### Failures and recovery

Every failure carries a stable code: `SERVICE_ROOT_MISSING`, `SERVICE_UNLOADABLE`, `SERVICE_FAILED`, `SERVICE_RESULT_INVALID`, `FEISHU_CREDENTIALS_MISSING`, `MODEL_PATH_UNSUPPORTED`, `INVALID_INPUT`, `PMID_OVER_BOUND`, `FILE_TYPE_UNSUPPORTED`, `FILE_UNREADABLE`, `FILE_TOO_LARGE`, or `CANCELLED`. The three file codes belong to the request, not to the service: a path outside the accepted extensions, a file the Host cannot read, and a file above `maxAnswerFileBytes` are all answers to a request this adapter refuses. A service that raises contributes its own message; a service that returns a value outside its published contract fails with the offending field path. A checkout removed after activation fails the affected call rather than silently reading something else.

The client view is the `taoluQa` projection key. It folds the durable `tool/call` and `tool/result` events of all four tool names, correlates them by call id, and serves the latest run plus a pending count. A call without a result is presented as `running` while the session runs and as `interrupted` once it does not; it is never presented as completed. Unmounting the plugin removes the four tools and the key.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tools reach the service; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

This package is an adapter, and it holds only the Consumer role over someone else's capability. Classification, retrieval, boundary gating, answer assembly, and phenotype lookup have one authority — the deployment's qa-service — and that authority is not duplicated here. What this package owns is the boundary: the configuration check, the module load, the request bound, the schema validation of every service return, the retention bounds, and the projection.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool and projection registration |
| [`src/service.ts`](src/service.ts) | The only place that reaches qa-service: root inspection, dynamic import, call preconditions, return validation |
| [`src/convert.ts`](src/convert.ts) | The four conversions from a validated service return to a bounded record |
| [`src/tool.ts`](src/tool.ts) | The four tool schemas, run outcomes, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluQa` fold and the running/interrupted reading |
| [`src/result.ts`](src/result.ts) | The persisted envelope and the failure-to-status mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds and the module, durable, and wire schemas |

### Adapter rules

- The request text is checked but never rewritten. Question extraction reads the caller's whitespace and line breaks, so trimming here would change the reading the service produces.
- The service's own fields are copied, never derived. An item's outcome, its routing target and reason, the boundary text it quotes, and a phenotype's PMIDs arrive in the record exactly as the service produced them; this package adds no high-risk flag, no match decision, and no summary of its own.
- Every service return is validated before a field is read. A qa-service module is an external, separately versioned module, so its return is a module boundary: the schemas tolerate an added key the service may grow, and require every key this package reads, so a rename fails loudly instead of reading `undefined`.
- Truncation is stated, never silent. A record whose item list or field text was cut keeps the service's own totals, sets its truncation flag, and appends a limitation naming what was cut.
- The service's model path is not published. qa-service chooses between its model and local paths from `OPENAI_API_KEY` in its own process environment, and this plugin sets no credential and passes none. A reading the service produced on its model path is reported as `MODEL_PATH_UNSUPPORTED` rather than relabelled, so a successful result's `engine` is always `local`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [GBD feasibility tool](../tool-gbd/README.md) — the sibling tool in this group, and the projection shape the `taoluQa` unit follows.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Session projection registry package](../../session/session-projection/) — the registry the `taoluQa` unit registers against.
- [Adding a tool](../../../docs/cookbook/adding-a-tool.md) — the tool package conventions this package follows.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool schemas

#### What the model sees

The model sees the generated [`qa_answer` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-qa) and its three sibling tools: one required string parameter each, none for `qa_knowledge`, and no path, entry id, knowledge text, or query language exists to fill. `qa_answer` takes the scheme document or question, `qa_triage` takes the text to classify, and `qa_phenotype_source` takes a question naming one phenotype. Each result text states the reading the service reached, the per-item outcome with the answer draft or the routing target and reason, the boundary and advisory lines that apply, and the record's own limitations; the same facts travel as validated `meta` for the client, so no client parses the prose.

#### Token effect

Each tool adds one property or none. A result's length follows the configured item and field bounds rather than the size of the knowledge base, and a routed reading returns no answer text at all.

#### KV Cache effect

Prefix-stable: the plugin registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what a result describes and what this package does not own.

- **One deployment's checkout, loaded by path** — the plugin imports `src` modules from the configured directory, so a checkout whose layout differs fails at activation. Node's own TypeScript type stripping loads them, which is why the adapter ships no build step of the service and no subprocess.
- **The local rule path only** — a deployment that sets `OPENAI_API_KEY` for its own model route makes qa-service take its model path, and every reading from that path then fails with `MODEL_PATH_UNSUPPORTED`. The service's published quality numbers, including its false-answer rate, describe the local path this package exposes.
- **Cancellation is observed at this adapter's boundaries** — the service functions take no cancellation signal, so an abort that arrives mid-call cannot interrupt it; the adapter checks the signal before the load, after the load, and after the call, and publishes no partly converted reading.
- **The phenotype path needs host credentials and the service's own network client** — it reads `FEISHU_APP_ID` and `FEISHU_APP_SECRET` from the process environment and reaches Feishu and PubMed through the service's own fetch, not through the harness web seam. Without either variable the tool fails with `FEISHU_CREDENTIALS_MISSING` before calling the service.
- **The knowledge base's truth lives in the deployment's own store** — `qa_knowledge` reports what the service's knowledge file currently holds. Refreshing that file is the service's own synchronization job, not a tool here.
- **Tool catalog and generator wiring are deferred** — this package's tools are not yet harvested into `docs/tool-catalog.md`, and `scripts/gen-tool-catalog.ts` does not name it. That integration, with its generated catalog rows, is a separate change.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tools nor the key exists.
- **A docx reaches the service as text, not through the service's own file intake** — `qa_answer` reads a docx with the service's `readDocx` and merges that reading into the request text, so the extraction runs over text. qa-service's own `intakeFromPaths` does more: it maps a comment to a question by its author's role and keeps our own reviewers' comments out of the question list. This adapter's route therefore reads every comment as material; on a shipped scheme template it asked four questions where the service's intake asked two. No question the service finds is lost (`tests/consistency.spec.ts` pins that against the real checkout), but a deployment that needs the author-role reading should call the service's intake path, which this package does not load.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The consistency spec compares this adapter's reading of a fixture document against `node scripts/answer.ts` in a qa-service checkout outside this repository, and skips with a printed reason when the deployment has none.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a request bound at or below the service's own text bound, a service return validated before any field is read, a retained value inside its configured and protocol bounds, and a projection whose pending set only shrinks — are asserted by this package's tests, and the event relations the projection relies on (`tool/call` and `tool/result` correlated by call id) are owned and runtime-checked by `@deepseek-ai/dsh-agent-loop`, not here.
