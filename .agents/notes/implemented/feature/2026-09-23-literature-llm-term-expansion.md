# Agent Note: Model-proposed literature terms and confirmed expressions

Status: implemented

English | [中文](2026-09-23-literature-llm-term-expansion.zh.md)

## Problem

A finite Chinese-to-English table cannot cover the research concepts users enter in the bibliometrics builder. A slot without an English term prevents a complete expression, while an existing curated entry used to replace every English proposal for its slot. A later expansion result could also leave an earlier automatic Query box expression visible after the user changed the structure.

## Decision

The current Session model proposes an English search term, related English alternatives, and optional MeSH candidates for each user-confirmed slot. Its instructions preserve every core factor of a compound concept and avoid unrelated methods, diseases, and broad parent categories. These instructions guide proposals; they do not verify clinical meaning or membership in the MeSH catalog.

The Host validates slot and operator counts, filters terms containing Han characters, uses a searchable model proposal before an existing curated fallback, and assembles the complete expression from the user's left-associative operators. An unresolved slot yields a null expression rather than silently shortening the boolean structure. Expansion makes no PubMed request and adds no `ctx.llm` call inside the tool.

The Web panel shows an automatic expression only when the expansion call's topic, slots, operators, and disabled terms still match its current builder. A stale or late expression cannot be confirmed as the current automatic result. A hand-written Query box remains user-owned across structure edits and is submitted verbatim only when the user clicks Confirm and search. This is a Web workflow guarantee: callers of `taolu_literature_execute_query` can still invoke the Host tool directly without a persisted approval token.

## Alternatives considered

**Keep adding curated translations.** A fixed list can help known terms, but cannot guarantee coverage of arbitrary or compound concepts and may overwrite a better current proposal. Existing entries remain a fallback, not the primary expansion path.

**Call another translator inside the tool or let the model write the entire query.** A separate model call adds an independent model operation and service configuration; free-form query construction also transfers ownership of the user's boolean structure to the model. The existing Session call proposes only terms, while the Host assembles the expression deterministically.

**Persist a Host approval token.** That would secure direct tool calls as well as the Web path, but requires a new durable authority and protocol. The current requirement is confirmation in the bibliometrics panel; the direct-call limitation is documented, not represented as a guarantee.

## Consequences

A model can propose an inaccurate English word or an invented MeSH heading. The page identifies these as proposals and exposes the whole expression before any GUI-initiated PubMed search; human review remains necessary. Model omissions cannot produce a partial expression, and editing the builder cannot silently submit a stale assembled one. The Host's direct execution tool remains callable outside the panel.

## Testing

`packages/taolu/tool-literature/tests/analyze.spec.ts` and `tool.spec.ts` cover candidate precedence, unresolved slots, left-associative assembly, and zero network requests during expansion. `packages/client/ui-taolu-research/tests/lit-workspace.client.spec.tsx` covers hand-entered slots, stale and late plans, preserved hand edits, and confirmation of the Query box text. The authored headless Session case `snapshots/session/literature-expand/` replays the assembled tool-facing exchange without a live model key.
