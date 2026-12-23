# Pi navigation

Chromium checked the single 方案答疑bot link in `scheme-studio/index.html`, followed `/hermes-qa/` to employee login and opened `/workbench/` directly. Doctor, Drive and Cleanup passed in `run.mjs`.

# Workbench authentication

The browser journey in `run.mjs` and `fixtures.mjs` passed with the default token login, logout and employee OAuth flow. The gateway case in `apps/qa-pi/host.test.mjs` exercised `taolu/index.mjs` with a synthetic HTTPS origin, read a historical session and received a WebSocket snapshot. Invalid host, origin, cross-site metadata and forwarded credentials failed on both transports.

## Employee search and relay

The Feishu fixture rejects page sizes above 50. The browser journey checks the three most recent cards and checks that group text stays out of relay requests and the session store. The Pi tests cover longer searches, rich posts, Chinese matching, PubMed proxy selection, fenced proposals, tool call limits and truncated answers.
