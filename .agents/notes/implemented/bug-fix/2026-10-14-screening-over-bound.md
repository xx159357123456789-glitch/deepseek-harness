# Agent Note: Route screening read PubMed through a fetch provider capped below its read bound

Status: implemented

English | [中文](2026-10-14-screening-over-bound.zh.md)

## Problem

A full-library research round on the production instance settled 12 of 14 route-screening rows as `PUBMED_RESPONSE_OVER_BOUND`. The screening tool reads PubMed through the shared `ctx.web` fetch provider, and the two sides disagreed about how large one response may be: every taolu entry preset configures `taolu-route-screening` with `pubmedMaxResponseChars: 1048576`, while the `web-fetch-http` provider row — mounted by `dsh-base` with no config — capped decoded bodies at its 100,000-character schema default. A real five-abstract `efetch` answer measured 139,339 characters on 2026-10-14, so the provider truncated it (`truncated: true`), the tool refused to parse a partial body, and the route reported over-bound instead of a verdict. The `taolu-gbd` and `taolu-literature` rows carry the same latent mismatch at their configured 524,288-character read bound.

## Decision

The fix is composition, not code. The taolu-web bundle patch (`packages/bundle/taolu-web/cordis.patch.yml`) restates the `web-fetch-http` row's whole `config` — a patch replaces the targeted row's whole config, the same mechanism this file already uses for the `webserver` and `connection` rows — with `maxBodyChars: 2000000`, above the widest consumer bound with headroom, and every other field at its schema default. An execution-level assertion in `packages/bundle/taolu-web/tests/entry-composition.spec.ts` pins the relationship: the composed Loader row's `maxBodyChars` must reach the 1,048,576-character screening read bound. The package README records the deployment prerequisite — the composed provider's `maxBodyChars` must reach the tool's configured `pubmedMaxResponseChars`. One host-level restatement covers every consumer of the shared provider, so the GBD and literature tools' 524,288-character bounds are covered by the same row.

## Alternatives considered

- **Per-request caps through the web seam** — letting `ctx.web.fetch` accept a per-call body cap would keep provider defaults tight for page fetching while giving PubMed readers their bound. It requires changing the `WebFetchRequest`/provider contract that every fetch provider implements — a shared-seam change to fix what is a deployment configuration defect — so it was rejected. If a future consumer genuinely needs per-request control, that is a separate seam decision.
- **Lowering the tools' read bounds to 100,000** — a designed five-article PubMed read already measures ~140,000 characters, so the tools would fail their own evidence read on every non-trivial query; the bound exists because the evidence is that large.
- **Raising the schema default in `dsh-web-fetch-http`** — the 100,000-character default is the shared base's network and memory posture for anonymous page fetches; moving every deployment's default to serve one product's PubMed readers inverts the ownership the bundle-patch layers exist for.

## Consequences

Route screening settles real verdicts on large PubMed responses, and the same row removes the latent truncation under the GBD and literature tools. The product's general `web_fetch` tool also answers through the 2,000,000-character cap: the provider cap protects network, memory, and decode work, not a model-facing budget — that separation stays with [tool-output spill files](../architecture/2026-07-08-tool-output-spill-files.md), and the pattern of configuring a provider resource bound above the tools' budgets mirrors [tool-call timeout policy](../architecture/2026-07-07-tool-call-timeout-policy.md). The same change corrected the full-library roster's bibliometrics row to the real three-step literature chain (`taolu_literature_decompose_topic` → `taolu_literature_expand_plan` → `taolu_literature_execute_query`) and recorded the whole-round authorization reading: one user-initiated full-library instruction authorizes the chain once, steps run in order without per-step confirmation, and the final query ships with the verdict's evidence anchors.

## Testing

`entry-composition.spec.ts` failed red on the new assertion before the patch — `TypeError: actual value must be number or bigint, received "undefined"`, because the row carried no config — and passes green after it (19/19). The measured efetch size and the provider default are recorded in the delivery report of the fixing change.
