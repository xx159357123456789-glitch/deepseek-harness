# Agent Note: Session-owned scheme tasks with explicit human confirmation

Status: implemented

## Problem

A local template form cannot preserve a route decision across reopening, distinguish late AI output from current requirements, or establish who confirmed a route. Rebuilding agent execution and persistence would duplicate DSH and create two authorities for one task.

## Decision

One scheme task uses one DSH Session. The Host records versioned requirements, cancellation, and human choices in Session events. The candidate tool stamps its result with the Host-minted run id and requirement revision. The projection accepts only results for the current active run. Neither the browser draft nor an RPC success acknowledgement is a confirmed business result.

The `scheme-task/host` entry owns the projection and human Remote once per process; `scheme-task/agent` contributes only the tool to each preset. This applies the existing [Host service ownership rule](2026-08-03-per-session-agent-presets.md), rather than introducing a task scheduler. Human commands use Session-bound slot callbacks; model execution uses ordinary DSH follow-ups and tools. Commands request the existing Session flush before acknowledging.

The task view and [manual generation path](../feature/2026-10-14-scheme-generate-ui.md) remain separate. Route cards are proposals, not validated datasets or bound template records. Confirming a route does not start research, alter a template, or export a file. Closing the dialog does not cancel server work; unsent drafts and preview selections are local.

## Alternatives considered

**Conversation text as task state.** Rejected: replay would need to infer confirmations from prose, and a delayed response could overwrite a later requirement. Structured projection facts preserve version ownership without a second database.

**Publishing the command service in every preset.** Rejected: the browser consumes the service outside the preset scope, and multiple presets would publish competing process-global instances. Tool registration remains preset-scoped.

**Automatically confirming an AI proposal.** Rejected: selecting a radio card is only a preview. A separate command records the human decision; the UI waits for the projection before reporting confirmation.

## Consequences

Cancellation rejects further results and uses DSH cancellation, without pretending to reverse completed effects. Cancelled or empty-result runs can be retried without editing the requirement. Duplicate confirmations and cancellations do not append duplicate decisions. A turn ending without candidates remains pending with explicit stop-and-retry guidance; no automatic crash continuation is promised.

The existing template workflow remains the fallback when task support is absent. Source composition tests drive the actual agent loop with a deterministic adapter; browser component previews use labeled example data. Deployment acceptance additionally requires a running Host that resolves the new package and preset entries. Package and component checks do not establish recommendation accuracy, data feasibility, or award eligibility.
