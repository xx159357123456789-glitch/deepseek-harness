# Research history navigation

## Sub-features

Open the selected session’s empty archive from either navigation bar and return to the current research.

## How to get to it (user POV)

In the fresh presales session choose Research history in Global panels. Return with Back to current research and repeat in Workspace navigation.

## Driving it with Playwright

Run `node .agents/skills/verify-taolu-web/run.mjs history`. Scope the Research history button to each named navigation landmark. Expect “This session has no research record yet.” in both cases. Click the back button each time and confirm the composer’s Modules button is visible again.

## Gotchas

“Select a Session” means session initialization failed. It cannot count as an empty archive. The run has no saved checks and cannot verify a populated snapshot.
