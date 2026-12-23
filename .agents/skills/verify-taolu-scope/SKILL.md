---
name: verify-taolu-scope
description: Check SQTL research module scope after changes to /modules parsing, overlapping command settlements or the taoluModules Session projection.
---

# Verify research scope

The client must show only the last logged selection and flag a different outstanding request until it fails or is recorded, even if an older command finishes late.

A false confirmation can lead a researcher to trust an answer as restricted to a dataset the agent has yet to select.

## Run

From the repository root with Node 24.14.1 and workspace dependencies installed (`pnpm install --frozen-lockfile`), run `node .agents/skills/verify-taolu-scope/check.mjs`. Node strips TypeScript types and executes the real fold directly. No model checker, compilation, credentials or running service is required.

Expect `PASS taoluModules: 105966 prefixes through depth 5`. The independent expectation reads the event history backwards. The latest valid request takes precedence. A successful settlement remains outstanding until a subsequent record, and a record before settlement changes the displayed selection immediately. Requesting the current set needs no pending indicator.

## Coverage and limits

Synced at `cd0d196e69e37bf78fbfd90ed201ee7cb0673909`.

- `packages/taolu/module-selection/src/projection.ts` supplies `taoluModulesProjectionDefinition.init`, synchronous `apply` and `wire.view`.
- `packages/taolu/module-selection/src/modules.ts` supplies `TAOLU_MODULE_IDS`, `parseModuleSelection` and `sameModuleSelection`. The registry defines the full set and is trusted.

Enumerate every prefix of zero to five events with up to two distinct command IDs in first-use order. Each run takes `all`, `gbd`, `geo`, ` geo,gbd,geo `, `gbd,`, `unknown` or missing input. Each can settle once, in either order, with success or error for valid inputs and only error for invalid inputs. Independent records may log all, GBD, GEO or both at any step. These are projection inputs, including histories a particular host may never emit. The check excludes storage, actual tool access, command scheduling, longer histories and other module combinations.

## Diagnose and maintain

Read the printed events in order and compare expected and actual wire fields. For example, run `all`, run `gbd`, then fail the first command. Removing the command ID comparison in `apply` makes that stale error clear the GBD pending indicator. Reproduce a finding against the command lifecycle in `packages/taolu/module-selection/src/index.ts` and the fixtures in `tests/projection.spec.ts` in that package. Report unreachable histories separately from reachable bugs. Preserve counterexamples and change the expectation only for an intentional change in semantics.

Run `git diff cd0d196e69e37bf78fbfd90ed201ee7cb0673909 -- packages/taolu/module-selection`. Reconcile the event alphabet and oracle with the changed code, repeat the command ID mutation on a clean scratch copy, restore it and rerun. Advance the sync SHA only after confirming the code and check agree. Use `/maintain-formal-verification-skill` for changes that skipped verification.
