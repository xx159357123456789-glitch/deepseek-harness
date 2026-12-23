---
name: verify-qa-bot
description: Verify Scheme Studio and both Pi surfaces with a local Chromium profile and loopback fixtures.
---

# Pi QA and workbench

Use Node 24.14 or later, Python 3.11, the repository pnpm install and Playwright Chromium from apps/web. Set CHROME_PATH only for a compatible alternative binary. Install Pi with `npm ci --prefix apps/qa-pi --workspaces=false --no-audit --no-fund`. Run `node .agents/skills/verify-qa-bot/run.mjs` at the repository root.

Doctor checks the eight frozen assets, manifest, existing generation, GEO and MIMIC routes, anonymous statuses and redirect targets. Drive opens the site in a disposable Chromium profile, follows the employee login flow with a synthetic callback, exchanges tokens through a loopback Feishu fixture, checks the three newest cards and verifies logout. It sends three workbench turns over HTTP, observes WebSocket events, cancels the first and reads back the interrupted prefix, FIFO order and assistant-aligned tool page. Cleanup closes the browser and listeners, removes the home and rebinds both ports.

Read `.proofs/verify-qa-bot/result.json` and the five PNGs including `sidebar.png` after a successful exit. The site uses one listener for both Pi handlers. A second listener serves synthetic model and Feishu responses. The device relay is in memory. No employee account, paid model, deployment, real group or historical data is verified.
