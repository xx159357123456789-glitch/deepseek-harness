# Startup diagnostics

Users see localized guidance when the desktop host cannot start.

## Sub-features

- heading, alert — Read the failure title and backend diagnostic.

## How to get to it (user POV)

Launch the desktop shell with the empty development project.

## Driving it with Electron

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **Startup diagnostics** — Run `node .agents/skills/verify-desktop/run.mjs`. Compare `#title` with the locale response and `#error` with the message from `window.dshDesktop.backend.status()`. Require matching window text in `window.png`.

## Gotchas

An emergency document or unrelated error fails this case. A healthy host requires a separate project.
