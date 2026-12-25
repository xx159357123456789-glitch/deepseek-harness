# Pi navigation

Chromium checked the single 方案答疑bot link in `scheme-studio/index.html`, followed `/hermes-qa/` to employee login and opened `/workbench/` directly. Doctor, Drive and Cleanup passed in `run.mjs`.

# Workbench authentication

The browser journey in `run.mjs` and `fixtures.mjs` passed with the default token login, logout and employee OAuth flow. The gateway case in `apps/qa-pi/host.test.mjs` exercised `taolu/index.mjs` with a synthetic HTTPS origin, read a historical session and received a WebSocket snapshot. Invalid host, origin, cross-site metadata and forwarded credentials failed on both transports.

## Employee search and relay

The Feishu fixture rejects page sizes above 50. The browser journey checks the three most recent cards and checks that group text stays out of relay requests and the session store. The Pi tests cover longer searches, rich posts, Chinese matching, PubMed proxy selection, fenced proposals, tool call limits and truncated answers.

# Memory migration tool

`apps/qa-pi/formal/engine/memory_migration.py` was checked outside the browser journey: the node --test suite (30 tests, 2026-12-25) covers migrate/idempotent-rerun/count against the loopback stub, leak-package rejection before any write, bank-id routing equivalence with `memory_reader._scope`, and a real `candidate.run_turn` recall proof with cross-user isolation. The audited 44-entry package itself stays out of the repo (scratch only); the tool refuses packages with local accounts, host paths or credential text.
