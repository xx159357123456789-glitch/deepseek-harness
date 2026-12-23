---
name: verify-desktop
description: Verify the apps/desktop (@deepseek-ai/dsh-desktop) Electron development shell after startup, localization, menu, keyboard or preload IPC changes.
---

# Verify Desktop

## Launch

Use an interactive Windows desktop, Node 24, pnpm, installed workspace dependencies and the workspace Electron binary. Read [the feature map](features/README.md). Run from the repository root, stopping if the build fails.

```sh
pnpm --filter @deepseek-ai/dsh-desktop build
node .agents/skills/verify-desktop/run.mjs
```

The runner launches the built main module and preloads with a copy of the renderer and an empty development project. It sets private HOME, USERPROFILE, APPDATA, LOCALAPPDATA, DSH_HOME, temp and Electron userData paths. Node attempts to load the absent desktop host. This deliberately exercises the startup failure window. No live backend, debugging port, updater feed or existing profile is needed.

## Doctor

Require `Doctor PASS`. The read-only check verifies the visible startup URL, private userData, locale IPC and expected host failure from backend status. For unexpected results inspect the run log and repeat the commands with a fresh profile.

## Drive

The runner compares the localized heading and alert to IPC, inspects the application menu and sends Tab through Electron to reach Restart. Leave keyboard focus with the window. Do not activate Restart because it would launch another process.

## Evidence

Inspect `.proofs/verify-desktop/run-*/window.png` for the alert and focus ring. Match the PID, backend message, menu, original focus, key and resulting focus in `state.json` to `electron.log` and `exit.json`. Require live UI and IPC observations for each mapped path. For future write actions verify the resulting files in the isolated profile before cleanup. A successful host session, plugin changes, updates and packaged recovery remain unverified.

## Cleanup

Electron quits after capture. The parent bounds the launch to 30 seconds, waits for its child to close, compares PID, profile path and version, then removes only its scratch directory. Require exit zero and `Cleanup PASS` with all four files retained. On interruption check the launch PID and private userData argument before stopping only that child.

## Helpers

`node .agents/skills/verify-desktop/run.mjs` loads `drive.mjs` inside Electron automatically. Use `/maintain-verification-skill` when shell journeys change.
