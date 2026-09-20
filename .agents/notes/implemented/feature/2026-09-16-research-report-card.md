# Agent Note: The multi-library research report card, and the right column's research history

Status: implemented

English | [中文](2026-09-16-research-report-card.zh.md)

## Problem

A taolu multi-library research round ran entirely inside the model: it called one tool per library and answered in prose. The right column shows one module's latest run, so a round spanning eight libraries had no single artifact, and its per-library outcome — which libraries answered, which failed, which were never reached — survived only in the answer text. A reader could not reopen an earlier round, and the product had no place to state that a library was not executed at all.

## Decision

One terminal tool carries the round's contract, the conversation derives a card from it, and the right column keeps this Session's rounds.

### The report tool is the card's contract carrier

`taolu_research_report` (package `@deepseek-ai/dsh-tool-research-report`) is a pure validator: the model submits one report per round — the topic, one entry per examined library with its status, evidence count, and summary, a reason for every failed or not-executed library, the cross-library conclusion, and the limitations — and the validated report becomes the persisted `tool/result.meta` envelope. The library roster is a closed product constant of eight names, including libraries no tool package serves yet, so `未执行` is expressible for a library the deployment cannot reach. `limitations` is a required argument: a present-but-empty list states the same thing as a round with nothing left unestablished, and one optionality rule is cheaper to hold than two.

### The client derives the card, and the events win

The client package registers a `ConversationNodeDefinition` over the turn's real `tool/call` and `tool/result` events: a library's row reads `completed`, `failed`, `running`, or `not_executed` because that is what the events show, while the envelope supplies only the topic, conclusion, limitations, evidence counts, and each entry's claim. A claim the events cannot support — a report naming a library `完成` with no successful call for it, or omitting a library the round did call — is marked as a deviation on that row instead of rendered as fact. An absent, malformed, or version-mismatched envelope renders no card, so a reader falls back to the generic tool card. This follows [client-derived tool presentation](../architecture/2026-08-23-client-derived-tool-presentation.md) rather than adding a second server-side rendering.

### The right column keeps this Session's rounds

No right-sidebar footer seat exists, so each module page's body is wrapped: the page keeps its own scrolling and the research history sits below it, listing this Session's rounds newest first and reopening any one as the same card body the conversation renders. The history reads the Chat target's nodes through the props seat the page already holds, so there is no second state to keep in step.

### What this deliberately does not do

Orchestration stays with the model: the driver skill states the order, the honest statuses, and the single terminal call, and no front end issues a multi-library run. Nothing is persisted outside the tool result, so no round survives a Session, and no recorded-session snapshot case ships with this increment because the taolu profile needs deployment-specific inputs that CI does not have.

## Alternatives considered

- **A session projection for the report.** A `taoluResearchReport` projection unit, the shape the GBD and scheme-answer modules use, would let several surfaces read one folded record. Given up: the card's rows must follow the turn's own tool events, so a fold would restate what the events already carry, and the envelope is the only durable artifact this increment needs.
- **Let the front end issue the multi-library run.** A composer control could dispatch all eight calls deterministically. Given up: the round's scope, its honest statuses, and its stop conditions are model judgement, and a front-end dispatcher would put orchestration behind a second implementation.
- **Render the report in the host presenter.** Given up: the report card's shape belongs to the product surface, and a minimal host presenter keeps a second build's envelope from rendering differently.
- **Carry the rounds beyond the Session.** Given up: durability would need a workspace-level artifact store; this increment keeps the tool result as the round's only durable artifact.

## Consequences

- The product's 方案 entry resolves seven shared research tools; the four entries' compositions and the composition test pin that set.
- A round reports a library it could not reach as `未执行` with its reason, so an incomplete round reads as incomplete rather than as a smaller complete one.
- The card is a pure function of the turn's events and the persisted envelope, so history prepends and windowed replays derive the same rows.
- The report envelope is the round's only durable artifact; the client package's README records that the history lists the rounds of the active Chat target.
- Supersedes none: it applies the client-derived presentation precedent to the taolu research surface.
