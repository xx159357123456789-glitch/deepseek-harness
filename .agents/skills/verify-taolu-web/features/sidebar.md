# Session sidebar

## Sub-features

Hide the session list to make room for research, then recover the current selection.

## How to get to it (user POV)

With the automatically created session selected, click Collapse sidebar at the upper left. Use Open sidebar to restore it.

## Driving it with Playwright

Run `node .agents/skills/verify-taolu-web/run.mjs sidebar`. Locate both buttons by accessible name. Confirm the Sessions tree disappears while collapsed and a selected tree item returns after reopening. Compare the initial and final session names in the saved accessibility snapshots.

## Gotchas

Use the 1440 × 960 desktop viewport. Collapse right sidebar controls a separate panel. A missing initial session is a setup failure.
