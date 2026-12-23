# Agent Note: One shared scheme template draft

Status: proposed

## Problem

Separate AI route matching and manual template selection force presales staff to restate requirements and give the model no authoritative template and parameter state. A route label also cannot distinguish transcriptomic phenotype review from bibliometric research.

## Decision

Use one Session-backed template draft for both entry paths. AI calls `taolu_scheme_draft`; the browser calls `selectTemplate`. The Host validates both against the configured manifest and appends the same `taolu/scheme-task/drafted` event. The workbench reads the latest projection, while only a human click composes the existing `taolu_scheme_generate` request.

Keep Host ownership and preset-scoped tool registration from [Session-owned scheme tasks](../../implemented/architecture/2026-10-30-session-owned-scheme-tasks.md). That note's explicit human confirmation remains necessary; its route-candidate task is superseded by the manifest-backed draft.

## Alternatives considered

**Keep route matching as an advanced mode.** Rejected: two task states make conversation and page edits diverge without adding business value.

**Parse recommendation prose in the browser.** Rejected: the model must submit a structured template id and values through a Host-validated operation.

**Generate immediately after AI selection.** Rejected: template choice, missing values, and document generation require human review.

## Consequences

A direct template choice and an AI recommendation edit the same state. The latest valid draft wins, rather than merging concurrent edits. Unknown templates and slot names fail before Session append. Old route events remain readable but cannot become a template choice. The template list and generated document stay separate sources of truth.

Focused tests cover validation and projection; a real Loader test covers the model tool and human update. Browser bundling verifies the assembled page. Cloud recommendation quality and real document generation require deployment acceptance.
