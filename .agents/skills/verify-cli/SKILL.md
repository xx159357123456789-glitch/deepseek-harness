---
name: verify-cli
description: Drive the dsh CLI in apps/cli after changes to launcher flags, profile initialization or configuration dumps. Capture isolated subprocess evidence.
---

# Verify dsh

## Launch

Use Node ^22.19 or >=24 and run `pnpm install` once at the workspace root. Run `node .agents/skills/verify-cli/run.mjs interactive` in a terminal. The first prompt means Doctor passed. Each command launches the real `apps/cli/src/bin.ts` through the workspace's `tsx/esm` loader with an empty temporary working directory, private HOME, USERPROFILE, DSH_HOME and config directories. Runs can overlap. Config dumps compose bundles without booting services or requiring credentials.

## Doctor

Run `node .agents/skills/verify-cli/run.mjs doctor`. The version must match apps/cli/package.json with exit 0, empty stderr and no Harness home created. Inspect doctor.json first on a failure.

## Drive

Press Enter to initialize trial. Inspect the printed manifest, then press Enter to test duplicate creation, reuse and conflicting flags. The helper prompts between subprocesses. The commands themselves are noninteractive. Run `node .agents/skills/verify-cli/run.mjs` for the same [journeys](features/README.md) unattended.

## Evidence

The first output line names `.proofs/verify-cli/<run-id>/`. Keep the argument list, exit status, signal and both streams in each step's JSON alongside the actual package.json and cordis.yml. Check the bundle in the manifest and dump, the unchanged manifest after rejection and identical output on reopen. A version check alone proves only launcher readiness. Never substitute mocks or a live profile.

## Cleanup

The helper waits for each child and removes its temporary directory on success or assertion failure. Confirm the final Cleaned line lists all seven files for a full run. Retain the proof directory. No server needs stopping.

## Helpers

`run.mjs` owns launch, assertions and teardown. Update the feature map and helper together when a command changes. Use `/maintain-verification-skill` when available.
