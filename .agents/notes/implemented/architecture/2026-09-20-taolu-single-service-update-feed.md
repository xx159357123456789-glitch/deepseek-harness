# Agent Note: The taolu delivery serves its update feed from the product process behind one LAN door

Status: implemented

English | [中文](2026-09-20-taolu-single-service-update-feed.zh.md)

## Problem

The strategy-C auto-update plan (frozen as `DESKTOP-AUTO-UPDATE-001-R2`) served the installer feed from the standalone gateway process (`apps/gateway`) on `0.0.0.0:3181`. That port was also the LAN door to the product itself: the dsh CLI intentionally refuses `--host 0.0.0.0` (the web surface runs tools, so an all-interfaces bind would expose remote code execution to the network), so LAN access to the product web page ran through the dumb TCP forward `architect/launch/lan-proxy.js` (`0.0.0.0:3181` → `127.0.0.1:3180`). The gateway process and that forward cannot bind 3181 at the same time, so keeping both functions alive meant keeping two separately maintained processes running, with no watchdog: the product died with the session that started it, and the update channel died with the gateway.

## Decision

User ruling (2026-09-20): one service, one door, one folder. The update feed moves into the always-on product process; the gateway process retires from the delivery path.

### The product process serves its own update feed

`packages/host/desktop-update-feed` registers webServer routes on the taolu composition: streaming files from a configured feed directory (`latest.yml`, installer, blockmap under `/_/harness/desktop/stable/<target>/`), `GET /api/version`, and `GET /api/download/:file`. Path safety admits basenames only; the version document keeps the gateway's honest error semantics (a missing `version.json` omits the installer section, a corrupt one is a `500 INSTALLER_METADATA_INVALID`). The feed routes carry no browser-session authentication because electron-updater presents no cookies; they expose only the files the operator publishes. The feed root is a validated `Config` field pointing at `architect/launch/installers/`, which is also the new default publish target of `publish-to-gateway.ts` (`apps/gateway/installers/` is retired).

### One port, kept alive by a scheduled task

`3180` is the only address: the taolu-web composition restates the webserver row's whole config to bind `0.0.0.0` deliberately (the webserver documents this as intentional network exposure; the CLI `--host` flag keeps its refusal so the choice stays a composition-level decision), which retires the lan-proxy forward entirely — the browser session token still gates the UI, and the feed routes are anonymous by design. `architect/launch/register-watchdog.ps1` registers a per-user scheduled task (`TaoluWatchdog`: at logon/startup and every minute) whose guard pass restarts the product when it stops listening, idempotently, using the production launcher's environment injection.

### The gateway process retires from the delivery path

Its search endpoints (`/api/nhanes/search` and the rest) keep their code and their contract for the future conversion of the research tools to gateway calls (`architect/plans/CLIENT-GATEWAY-ARCHITECTURE.md`); no desktop client depends on them today.

## Alternatives considered

Reviving the gateway process as the sole owner of 3181 and giving it a reverse proxy to 3180 keeps the feed code where R2 wrote it but still leaves two processes to babysit and squeezes the product page behind a second hop; rejected against the user's one-port ruling. Keeping the lan-proxy forward (0.0.0.0:3181 → 127.0.0.1:3180) was the initial deployment shape, but door and product are two components to watch and its exposure is identical to binding 0.0.0.0 directly; the user's final ruling takes the direct bind through composition configuration — the CLI `--host` flag refusal stays, so the choice can only be made explicitly at the composition layer, and the browser token still gates the pages.

## Consequences

Publishing a release is one command (`publish:gateway`) into a folder the watchdog-kept product serves; colleagues' installed clients detect and apply updates themselves. On colleague machines the research tools still read deployment-local data paths (`D:\claude\taolu\assets`, `D:\fady\qa-service`), so this round's acceptance is install, update, and run — the gateway-based conversion stays the follow-up. The production release red line (forced https, COS upload) of the 2026-08-25 desktop packaging note is untouched; that note remains the authority for release signing and update units, and this note records only the delivery deployment of the strategy-C decision.

## Verification

`PRESALES-DELIVERY-002` (`architect/plans/PRESALES-DELIVERY-002.json`): plugin and composition unit tests (F-S1), watchdog registration and recovery (W-S1), end-to-end curls of the packaged `app-update.yml` feed direct on 3180 (E-S1), typecheck and focused suites (T-S1), clean-machine v1→v2 upgrade with the user (U-S1).
