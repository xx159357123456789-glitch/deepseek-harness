# Agent Note: Scheme Studio hosts both Pi entrypoints

Status: implemented

English | [中文](2026-12-23-sqtl-pi-main-wiring.zh.md)

## Problem

Scheme Studio owns the root page. The standalone workbench also serves its page there. Employee login cookies only cover `/hermes-qa`, so a direct call to the same handler under `/api/qa` loses the browser session.

## Decision

An explicit `SQTL_PI_CONFIG` mounts both Pi handlers on the site listener. The workbench serves `/workbench/` and handles session HTTP and WebSocket traffic. The employee handler retains its OAuth callback and cookie path. Supported API aliases redirect with HTTP 307 to preserve request methods and bodies. Both handlers import the same Pi core and keep separate stores and grants.

The mounted workbench accepts a single shared account with `browserAuth: "open"` only when `gatewayAuth: true` explicitly delegates authentication to the reverse proxy. A matching public origin alone cannot establish who may read the shared history. The handler requires a loopback listener and rejects forwarded Authorization headers in this mode.

The employee handler matches group text, rich posts and filenames locally. The model sees counts only. Recent message cards go directly to the current page so neither the relay nor the session store receives group bodies. A search that reaches the page limit with more results fails to avoid reporting a partial count as complete.

## Alternatives considered

**Separate upstream listeners** require extra origin and upgrade forwarding and leave the root path conflict unresolved on a shared domain.

**Widening the employee cookie path** exposes it to unrelated site routes. The redirect limits its use to the employee handler.

## Consequences

The site and both handlers share a process lifecycle. Enabling Pi requires matching HTTPS origins and the independent locked Pi dependencies. Alias callers must follow same-origin redirects. A failed configuration stops startup.
