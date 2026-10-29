# Agent Note: The FAERS page names the mode and exports what it shows

Status: implemented

English | [中文](2026-10-09-faers-mode-selector-csv-export.zh.md)

## Problem

The FAERS page shipped with one keyword box and no mode control, while `taolu_faers_signal_precheck` already declares three precheck modes (`drug` / `disease` / `reaction`). The composed request never named the mode, so the model inferred it from the keyword — and "look up an indication" read as a drug search. Two smaller gaps rode along: a Chinese keyword hit the source's English drug/term columns as a false `no_match` with nothing telling the model to translate, and the page offered no way to carry a facet table into a presales document.

## Decision

**Name the mode; translate before querying; export what the page already shows.** The workspace opens with a mode selector feeding `composeFaersRequest(mode, query, t)`, whose message carries `mode=` explicitly. A keyword containing CJK text appends the translation instruction (English generic name or MedDRA term before calling); an all-ASCII keyword does not, so the common path stays one sentence shorter. Every non-empty facet family in the settled record carries an "Export CSV" action that serializes the family's buckets with `faersSectionCsv` — BOM-prefixed, CRLF-delimited, quoting per RFC 4180 — into a browser download named with the family kind and the run's start time. The export reads the durable projection record and issues no query of its own.

## Alternatives considered

**Let the model keep inferring the mode.** Rejected: the misread is invisible and lands in a report count the customer quotes.

**Server-side or tool-side export.** Rejected by the package's standing rule: the page reads durable fields and talks to no endpoint; a CSV of what is already on screen needs no new channel.

## Consequences

The mode is deterministic from the page, Chinese keywords stop producing silent false `no_match` readings, and the CSV a presales engineer downloads is byte-identical to the record they saw. No tool schema, record format, or persistent state changed.

## Testing

`tests/record-pages.client.spec.tsx` drives the mode switch into the composed message, asserts the translation hint appears for a CJK keyword and not for an ASCII one, smokes the download path with a mocked `createObjectURL`, and pins `faersSectionCsv` byte for byte — BOM first char, quoted comma/quote cells, row order.
