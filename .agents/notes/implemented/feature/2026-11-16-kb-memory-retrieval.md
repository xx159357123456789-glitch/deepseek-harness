# Agent Note: KB cross-session retrieval, personal memory, and the assistant plugin

Status: implemented

English | [中文](2026-11-16-kb-memory-retrieval.zh.md)

## Problem

Milestone M3 (`architect/specs/KB-M3-001.md`) turns the M2 store into a knowledge assistant: same-day questions answered in a brand-new session without the original conversation (R06), personal memory that takes effect on the next answer and survives restarts (R10), Chinese/English mixed recall as a baseline correctness assertion (review §T3), and lightweight relevance tagging at ingest time. The session attach must go through the framework's formal create-or-adopt seam; one-shot Q&A dressed up as cross-session is forbidden.

## Decision

Four packages extend `packages/kb/`, and the store's SQLite schema bumps to version 2 (new tables only; v1 rows and semantics unchanged):

- `retrieval` — an FTS5 `trigram` virtual table (`kb_fts`) holding title, briefing, key claims, the immutable snapshot text, and topics per interpreted record. A runtime probe asserts FTS5 + trigram availability before the design relies on it (probed on Node 24 / SQLite 3.51.2: available). Queries are tokenized into quoted trigram phrase terms (CJK sliding window, lowercase ASCII words) OR-joined for recall; sub-trigram terms (2-char CJK, short ASCII) travel as LIKE terms scanned over candidate rows in JS, bounded by the date filter. Cross-language recall rides the corpus itself: an English source's briefing is Chinese, a Chinese source keeps original-language terms. The `kb_longterm_knowledge` page exists and is empty by contract until the M4 merge; every query answer states that explicitly.
- `memory` — one `memories` row per entry with kind (preference/correction/fact/goal), epistemic source (user-statement/author-view/model-inference) as its own never-merged field, a topic key, and a current/superseded lifecycle. `addMemory` supersedes same-topic currents in one transaction; corrections are visible to the very next read and survive restarts because SQLite is the only authority. Superseded rows are retained as evidence. User statements render as "未经核实" in the model-facing formatting — never auto-promoted to verified facts.
- `tagging` — rule-first relevance against the user's AI-application direction. Course verdicts read only title+topics (identity fields): a subject word inside a briefing must not tag low (《炮轰AI科普乱象》 mentioning 概率论 once is still AI commentary). The AI verdict may read the interpretation head, because English-language sources carry their signal in the Chinese briefing. Unconfident inputs fall back to exactly one model call (`basis: model`); tagging failures leave the record untagged and reported, never guessed.
- `assistant` — the Cordis plugin pair (`./src/startup.ts` CLI provider + `./src/runner.ts`): four tools (`kb_search`, `kb_today`, `kb_memory_list`, `kb_memory_add`) registered on `ctx.tools`, a fixed rules section stating the external-data treatment and the three-way memory rule, and the runner attaching the user session through the formal seam — `sessionQuery.observeSession` first, `agents.resume` on a persisted match (cwd conflict fails loud), `agents.create` otherwise. Active memories and the same-day report ride the first request as injected durable context; the M2 fence (`fenceSnapshotText` per-call boundary, close-line prefixing) wraps every tool result derived from fetched sources.

The profile is a dedicated isolated `DSH_HOME` profile (`kb`, bundle list `@deepseek-ai/dsh-base` only) — the user's running web instance is never touched. Plugins resolve through a junction into the workspace and load as TypeScript sources under the repo's tsx-based source launch.

## Alternatives considered

- **jieba or an external tokenizer dependency** — rejected: the trigram tokenizer is built into the runtime's SQLite, needs no dependency, and the LIKE path covers its only real gap (sub-3-char queries).
- **FTS5 with the default unicode61 tokenizer** — rejected after the probe: contiguous CJK text stays one token, so phrase queries fail; `tokenize='trigram'` is load-bearing in the schema.
- **Session restore via the SDK server** — rejected: the shipped SDK server only creates sessions and throws on an existing id; `agents.resume` is the framework's formal cross-restart path (M0 seam evidence).
- **Injecting memory only through a system-prompt section** — rejected for the preference case: a section provider is re-evaluated per assembly but the runner's injection keeps the preference in the same durable channel as the day report and is visible in the session log; the section carries the rules, the injection carries the data.

## Consequences (adversarial-acceptance patch, same day)

Independent adversarial acceptance (KB-M3-TEST) confirmed the 98-case suite and the memory contract, then raised five findings plus one missing end-to-end test; all landed in the patch:

- **Memory source-composition guard**: a cross-source topic replacement (and the no-topic `correctMemory` path) is refused unless the replacement is a `correction` with non-empty evidence — without it, external material could induce the model to write an instruction in as a "user statement" that then rides the first-request injection. Five tests pin the guard.
- **Memory-ingest boundary in the rules section**: only the user's own conversational words may enter `user-statement` memory; tool-returned external content never enters memory, let alone as a user statement.
- **`kb_memory_correct` tool**: `correctMemory` was unreachable by the model for no-topic entries; the new tool requires evidence.
- **Relevance rules tightened twice while testing ingest end to end** (real `example.com`/`example.net` ingests through the full pipeline, tags landing in-ledger from the pipeline's own `tagRecord` at ingest time): the briefing is template-generated prose that mentions AI 应用开发者, so rule verdicts now read only the identity fields (title + topics) — never the interpretation — and short ASCII terms ('ai', 'gpt', 'rag') match on word boundaries instead of substrings ("cert**ai**n" used to fire). The ledger after the re-tag: high 5 / low 5, `rule` 6 + `model` 4; the acceptance samples are unchanged (math/history low, AI courses high).
- **Acceptance-document corrections**: the run9 counts now quote the log verbatim (高 5/低 3 at that moment), run3/run4 carry the honest timing note (the FTS index did not exist yet at those rounds; the preference evidence rode the kb_today injection snapshot), and the LIKE-scan column asymmetry (snapshot excluded) is declared as a known limitation left to M4.

## Consequences

- Schema v2 is additive; opening an M2 data root migrates in place and all M2 tests stay green.
- Backfill is explicit: `cli.ts reindex --date` rebuilds corpus rows from the store (no model calls) and `cli.ts tag --date` backfills the ledger; both exist because records ingested before this milestone predate the index and the tags.
- Relevance rules are intentionally conservative about the fallback: `basis` records whether a rule or the model decided, and the ledger prints both.
- The assistant profile requires the model credential through the inherited environment (`DEEPSEEK_API_KEY`); the isolated home inherits it, it is not copied anywhere.

## Testing

`packages/kb/*/tests` (96 cases total) add cross-language recall on fixed assertions, the empty long-term page contract, reindex rebuilds, the memory state machine (immediate effect, restart stability via a fresh store handle, superseded retention, source separation), rule tagging with the two regression cases (interpretation-mention must not tag low; title course words stay low over AI words in the briefing), model-fallback parsing and its fail-loud path, ledger upsert, tool-result fencing reusing the M2 defense byte-for-byte, and the create-or-adopt branch table (live adopt, resume, cwd conflict, create, error propagation).

## Related

- [KB-M3-001 milestone spec](../../../architect/specs/KB-M3-001.md)
- [M2 acceptance](../../../architect/audits/KB-M2-001-ACCEPTANCE.md)
- [M0 seam evidence](../../../architect/audits/KB-M0-004-SEAM-EVIDENCE.md)
