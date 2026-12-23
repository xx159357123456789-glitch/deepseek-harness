# Workbench authentication

The browser journey in `run.mjs` and `fixtures.mjs` passed with the default token login, logout and employee OAuth flow. The gateway case in `apps/qa-pi/host.test.mjs` exercised `taolu/index.mjs` with a synthetic HTTPS origin, read a historical session and received a WebSocket snapshot. Invalid host, origin, cross-site metadata and forwarded credentials failed on both transports.
