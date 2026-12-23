# Keyboard recovery navigation

Users can reach Restart from the startup error by keyboard.

## Sub-features

- focus — Move focus to the available recovery action.

## How to get to it (user POV)

Press Tab once on the initial failure screen.

## Driving it with Electron

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **Keyboard recovery navigation** — Run `node .agents/skills/verify-desktop/run.mjs`. Check `state.json` for a change from initial focus to `restart` and inspect the ring around `#restart` in `window.png`.

## Gotchas

Do not press Enter. Relaunch and packaged configuration reset are outside this smoke run.
