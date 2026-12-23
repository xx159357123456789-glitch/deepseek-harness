# Skill discovery and retrieval

Clients list modules and open their Markdown instructions.

## Sub-features

- list, read, missing — List modules, fetch the selected skill and request a missing name.

## How to get to it (user POV)

Open `GET /api/skills` and use the returned `path` for the selected module.

## Driving it with HTTP

Preconditions: [Baseline setup](README.md#baseline-preconditions).

- **Skill discovery and retrieval** — Run `node --import tsx/esm .agents/skills/verify-gateway/run.mjs`. Require one 200 list entry and a 200 detail with the same module and seeded Markdown. `GET /api/skills/absent` must return 404 with `SKILL_NOT_FOUND`.

## Gotchas

The detail path omits `.md`. The generated suffix changes on each run.
