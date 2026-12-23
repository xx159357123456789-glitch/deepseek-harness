# Version discovery

Clients discover the server version and available modules.

## Sub-features

- metadata — Read the build and available assets.

## How to get to it (user POV)

Request `GET /api/version` before selecting a module.

## Driving it with HTTP

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **Version discovery** — Run `node --import tsx/esm .agents/skills/verify-gateway/run.mjs`. Inspect the first response for HTTP 200, package version, `mr`, one run-specific `.md` name and no installer.

## Gotchas

An unexpected installer or skill means isolation failed.
