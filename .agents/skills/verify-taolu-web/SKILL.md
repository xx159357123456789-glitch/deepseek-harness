---
name: verify-taolu-web
description: Drive the SQTL Taolu presales workbench in apps/web with isolated Playwright Chromium after changing research modules, history, session navigation or profile startup.
---

# Verify SQTL Web

## Launch

Use a disposable checkout without a root `.env`. Run from the repository root on Windows with Node 24.14.1 and pnpm 11.7.0. Prepare once and rebuild after changing source.

```powershell
pnpm install --frozen-lockfile
node apps/web/node_modules/playwright/cli.js install chromium --only-shell
node .agents/skills/verify-taolu-web/build.mjs
node .agents/skills/verify-taolu-web/run.mjs modules
```

The helper builds the native addon, compiles both TypeScript projects, bundles the host and client, and runs the apps/web Vite build.

The runner starts the Node command behind `pnpm dsh --profile taolu` with `--no-open` and a temporary loopback overlay. The overlay provides the host directory picker for initial workspace creation. The browser-files plugin owns the client picker. The Taolu profile serves apps/web and its own API. The retired standalone apps/gateway process is unnecessary. Each run uses port zero, a fresh DSH and OS home, a temporary browser profile, the checked-in scheme templates and the shipped presets. Taolu uses open browser auth. The app registers taolu-workspace and selects Presales Solution Agent automatically. No live key or dataset is needed. The embedded gateway uses NHANES, GEO and QA fixtures. Preset tools target unusable loopback port zero and browser requests outside the app origin are blocked. Do not submit research.

## Doctor

Run `node .agents/skills/verify-taolu-web/run.mjs doctor` for a fresh launch with read-only checks and automatic cleanup. Each journey runs the same checks before clicking. The child’s `dsh web:` line supplies the origin. Wait for `Doctor PASS` after HTTP 200, a live child, matching browser origin, selected session, presales preset, local workspace directory, Modules button and no alert. Inspect startup errors and the last captured state on failure.

## Drive

Choose the [feature map](features/README.md) entry and run its command. The default is `modules`. The other arguments are `history` and `sidebar`. Use English Playwright role locators, the Presales Solution Agent heading and a 1440 × 960 viewport. Exercise every mapped route for the feature.

## Evidence

Read the printed `.proofs/verify-taolu-web/<run-id>/` directory. Numbered screenshots pair with actions and accessibility snapshots in `state.json`. Compare before, intermediate and resulting states. Startup checks the actual workspace creation. These journeys test transient UI state. For new persistence journeys verify the file or reloaded record too. Drive user controls, avoid internal setters and mock only external services at established adapters. Check network or disk effects before claiming a dry run. Keep evidence local because screenshots may contain paths.

## Cleanup

Each command closes its browser, stops only its own child, removes the temporary home, rebinds and releases the assigned port, then checks the retained evidence. Require both `Cleanup released` and the final `PASS`. Never terminate by process name. Build artifacts remain for reuse. Use `/maintain-verification-skill` when the routes or startup requirements change.
