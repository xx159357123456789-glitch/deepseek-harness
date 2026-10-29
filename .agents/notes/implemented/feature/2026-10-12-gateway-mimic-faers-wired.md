# Agent Note: The gateway executes MIMIC/FAERS for real, and the tools ride it

Status: implemented

English | [中文](2026-10-12-gateway-mimic-faers-wired.zh.md)

## Problem

The product's presales prechecks ran the database inside each tool plugin, while the `taolu-gateway` host plugin — the LAN's program interface for the desktop tools and scripts — answered `501 DB_NOT_WIRED` on its two database routes. There was no program-API way to run a MIMIC funnel or a FAERS precheck, and the tool-side remote mode that would ride the gateway dropped `mode` (and could not carry `filters` at all): its request was a keyword-only GET.

## Decision

**The gateway's two database routes are thin adapters over the tool packages' own runners** — the same pattern every other retrieval route already follows. `POST /api/mimic/check` runs `runFeasibility` against the deployment's knowledge base (paths derived from `dataRoot`) and PostgreSQL; `/api/faers/search` keeps the retired `GET ?q=` contract for desktop callers (drug mode, no filters) and accepts `POST { mode, query, filters? }` for the full shape, answering with the tool's settled record. Both routes map failure codes by meaning (`INVALID_INPUT` 400, `SOURCE_UNAVAILABLE`/`CONFIGURATION` 503, `TIMEOUT` 504) and keep the honest `503 DB_NOT_CONFIGURED` when credentials are absent. Inside the gateway the runners' own `gatewayUrl` is pinned empty — a non-empty value would loop the call into the very same server.

The tools' remote mode grew to carry the full call: `taolu_faers_signal_precheck` POSTs `{ mode, query, filters? }` and validates the answer against the record schema instead of trusting the wire (the old cast is gone). The shipped presets point only the MIMIC/FAERS rows at the gateway through a new deployment variable `TAOLU_PG_GATEWAY_URL` (`http://127.0.0.1:3180`), so the other research tools keep their local reads unchanged, and the FAERS rows declare `gatewayRequestTimeoutMs: 310000` — a remote deadline must cover the measured ~100–130 s a filtered drug call runs, or remote mode would time out calls the gateway was still answering.

## Consequences

The precheck is one HTTP call any LAN caller can make directly — a script gets a FAERS distribution or a MIMIC funnel with no session and no model — while the workbench's model chain, session record, and page rendering are unchanged; the tools' local mode remains intact for a gateway-less deployment. The gateway's Config gains required `mimic`/`faers` blocks, so a deployment patch from before this change fails activation until it adds them (this deployment's patch carries them).

## Testing

`gateway.spec.ts` boots the real composition and drives both routes with scripted runners: the POST shape, the GET desktop contract, and the 400/503/504 failure mapping. `tool-faers/tests/gateway.spec.ts` pins the remote-mode POST body (mode + filters forwarded, none when absent) and the unreadable-record refusal. End to end on the deployment server, both routes answered real counts through `Invoke-WebRequest`, and the workbench's precheck pages settled records through the gateway loopback.
