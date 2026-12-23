# Agent Note: One presales identity for the taolu product

Status: implemented

English | [中文](2026-11-02-presales-only-identity.zh.md)

## Problem

Customer-question handling, feasibility research, and scheme preparation belong to one presales workflow. Separate operations, presales, proposal, and after-sales identities duplicate most composition rows and require users to understand tool availability before starting work. Hiding an entry screen alone leaves alternate identities available through preset settings and creation calls.

## Decision

The product ships only `shouqian`, defaults unnamed Sessions to it, excludes coding and user-authored preset roots, and disables the `ui-agent-preset` plugin. The proposal preset's reviewed-knowledge-base tools join the presales composition; removing an identity does not remove scheme answers or research modules. Non-presales preset directories and unused mode-selection locale keys are absent from the product source. Generic Harness preset support remains available to other products.

Stored Session generations are never rewritten to replace an identity. Deployment checks every stored generation's header and latest preset-selection event before removing configurations and refuses removal if a Session still names a retired identity. The inspected public deployment has 40 generations using `shouqian`; it needs no alias or log migration. Backups remain outside the scanned preset root. A deployment with another recorded identity needs a separate preservation decision rather than a silent reassignment.

The settings document's effective preset preference is reset to `shouqian`, with mode selection disabled, during the deployment. Other settings, including privacy choices and enabled connectors, are preserved. Automatic entry waits for the Workspace list's `ready` phase; an empty pending snapshot cannot trigger directory provisioning.

## Alternatives considered

**Hide only the entry cards.** This keeps alternate identity configurations, authoring, and preset settings. The user explicitly chose complete removal instead.

**Remove the proposal tools with its identity.** Scheme answers remain a presales task. Consolidating the tool row preserves that capability without preserving another identity.

**Rewrite historical identities or add aliases without recorded consumers.** Rewriting immutable generations changes durable facts; aliases add a permanent alternate identity mechanism. The inspected deployment needs neither.

## Consequences

New Sessions have one identity and the complete research and scheme-answer tool set. Required qa-service inputs are validated when presales mounts, so a deployment lacking its reviewed knowledge-base service refuses Session creation. Users cannot create additional identities through the disabled user root. Identity-specific workflows require an explicit future product decision, not another hidden preset directory.

The [authenticated remote-settings decision](../architecture/2026-10-30-authenticated-remote-settings.md) remains active for persistence, shared settings, privacy, and modal ownership; this decision partially supersedes only its preset-section visibility. The [module-selection decision](../feature/2026-09-16-module-selection-chat-scope.md) remains active: selecting research modules is not selecting an identity. No existing implemented note is fully superseded or archived.

## Verification

The real-Loader [composition spec](../../../../packages/bundle/taolu-web/tests/entry-composition.spec.ts) observes one healthy preset, one default, excluded user-authored identities, refusal to mount retired ids or copy another identity, hidden preset UI, and the consolidated tool set. It retains required-input failures and Session-scoped executor checks. The [entry-readiness spec](../../../../packages/client/ui-taolu-research/tests/entry-readiness.client.spec.tsx) distinguishes pending snapshots from confirmed empty lists. Public browser acceptance reads the actual preset roster and visible settings sections, creates a default blank Session, and checks refusal of retired-identity creation without making a model request.
