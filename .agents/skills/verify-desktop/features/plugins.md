# Plugin menu availability

Development users see that desktop plugin management requires a packaged app.

## Sub-features

- availability — Read the localized disabled menu entry.

## How to get to it (user POV)

Open the application menu and inspect the desktop plugins entry.

## Driving it with Electron

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **Plugin menu availability** — Run `node .agents/skills/verify-desktop/run.mjs`. Check the real Electron application menu in `state.json`. Its plugin label must match `pluginsMenuPackagedOnly` from locale IPC and `enabled` must be false.

## Gotchas

The harness reads the native menu model. It does not open the dropdown or install plugins.
