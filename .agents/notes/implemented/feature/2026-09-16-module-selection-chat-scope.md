# Agent Note: Session module selection scopes each chat to checked modules

Status: implemented

English | [中文](2026-09-16-module-selection-chat-scope.zh.md)

## Problem

The workbench's module palette listed ten connected modules, and every session could reach every module's knowledge base and skill no matter what the user was investigating. Capability facts (已接入) and per-conversation scope are different facts the product conflated, and after REQ-W3-005 flattened the four entries to share all modules there was no mechanism at all to narrow one chat.

## Decision

The user chose prompt+catalog-level gating over executor-level isolation. A `/modules <all|id,id,…>` command writes a log-only `taolu/modules` session event (latest-wins, whole-value replace); the `taoluModules` projection folds it; and one selection feeds three surfaces — the `taolu:modules` prompt section (empty while all ten are selected), a `SkillRegistry.registerVisibility` contribution that filters the model-facing catalog and the `skill` loader through the same read, and the projection the browser checkboxes render. Three mechanics carry the design: the visibility seam filters after the registry's collect cache, so per-session visibility never enters a cache key; the section and the seam read the same current set (a pending selection wins over the log) so prose and catalog cannot disagree; and the tool catalog itself is never trimmed, because trimming would churn the request prefix on every toggle (the plan-mode catalog precedent).

## Alternatives considered

Executor-level hard isolation — unselected modules' tools refusing at the executor — was rejected by the user as several times costlier (a session-scoped tool-gating mechanism touching tool assembly); the REQ-ENTRY-002 executor-proof standard remains available if the product ever needs that strength. Prompt-section-only gating was rejected because unchecked skills would stay advertised and loadable, contradicting the confirmed catalog-level strength. Rewriting the catalog message from a product listener was rejected as fragile listener-ordering plus a catalog/loader divergence risk.

## Consequences

Logs written by this feature are refused by older builds: the event carries no `ignorable` marker on purpose, because a build that cannot see the scope must not reconstruct sessions under the wrong one. The checkboxes need a composed commands registry — a deployment with the projection but without one renders enabled-looking toggles that do nothing. A keyless recorded-session snapshot for this model-visible change is deferred (the taolu deployment's environment is machine-specific; the substitute evidence is the selection package's REAL Loader composition spec plus the client specs), following the research-report card's precedent. The plan-registration gate reads `planReview.status` as undefined regardless of payload shape, so this increment's three plans were hand-written into `architect/plans/` with their independent-review verdicts recorded in file, following the SCHEME-MODULE-001 / RESEARCH-CARD-001 / WAVE2-MVP-PARALLEL-001 precedent chain; budget a review round that reviews the hand-written file directly. The per-module knowledge-source sentences live in both the skills README mapping table (the authority) and the selection package's section renderer, so the same-batch update discipline applies to that pair. This note extends [the sidebar module foot](2026-09-14-module-picker-in-sidebar-foot.md), [the palette](2026-09-15-module-picker-command-palette.md), and [the composer module entry](2026-09-15-module-entry-in-composer.md): palette rows keep opening their work pages, and each row now also carries a checkbox whose checked set scopes the session; updating the palette note's recorded facts for the checkbox is left to the batch that owns those notes, which another session is concurrently maintaining.
