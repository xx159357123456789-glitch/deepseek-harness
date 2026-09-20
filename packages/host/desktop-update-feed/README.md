---
description: "Host half of desktop-update-feed: the operator-published desktop installer feed and version document as three anonymous webServer routes for the strategy-C LAN delivery."
---

# @deepseek-ai/dsh-host-desktop-update-feed

## Summary

Mount `dsh-host-desktop-update-feed` in the always-on product composition to serve the desktop client's update feed from the product process itself, so the strategy-C LAN delivery keeps one service, one door, and one publish folder (`architect/plans/PRESALES-DELIVERY-002.json`). The plugin registers three GET routes: `/_/harness/desktop/stable/<target>/<file>` streams the operator-published channel document, installer, and blockmap; `/api/version` reports the publication commit point; `/api/download/<file>` streams one published file by name.

## Configuration

| Field | Meaning |
|---|---|
| `feedRoot` | Absolute path of the published feed directory; must exist at mount. A deployment names it through `TAOLU_UPDATE_FEED_ROOT` (the taolu-web patch reads the environment). |

## Trust story

These routes never consult the composition's `connection` service: the desktop updater presents no browser session, so the feed is anonymous by design. The exposure is bounded by construction — GET only, one operator-published directory, names admitted through the fixed target set plus basename equality, no path escapes, and no session, tool, or model-visible state behind the routes. A missing `version.json` omits the installer section; a corrupt one is a loud `500 INSTALLER_METADATA_INVALID`, never a silent "no update".

## Known Limitations and Deferred Work

None.
