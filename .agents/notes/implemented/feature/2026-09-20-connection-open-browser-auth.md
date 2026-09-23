# Open browser-auth mode for LAN business ports

## Context

The taolu presales product serves colleagues on one LAN business port (user ruling 2026-09-20: 3180 binds all interfaces and carries the product page, installer feed, and updater). The connection plugin's browser authentication mints a random launch token per process and gates every request behind a token-to-cookie exchange, so the printed URL is unsharable: colleagues opening the bare port URL receive `dsh web authentication required; reopen the URL printed by dsh web`.

## Decision

`client-connection` gains a `browserAuth` config field with modes `'token-cookie'` (default, prior behavior) and `'open'`. Open mode creates the permissive `BrowserAuth.createOpen()` owner: no launch token is minted, `authenticatedUrl` returns the clean root URL, and `authorizeIndex`/`isAuthenticated` accept every request. The `/api` Host/Origin trust fence in `api-request-trust.ts` applies in both modes. `packages/bundle/taolu-web/cordis.patch.yml` restates the connection row with `browserAuth: open`.

## What was given up

Browser-session authentication on deployments that opt in: anyone who can reach the port uses the agent, its tools, and the credentials the process holds. The default mode and every existing deployment keep the token gate. DNS-rebinding and cross-site defenses remain active in both modes.

## Verification

Package vitest 164/164 including the new open-mode spec (clean URL, cookieless index serving, cookieless trust); `tsc -b packages/client/connection` clean; live taolu restart on 3180 serves `/` and `/api` without a token.
