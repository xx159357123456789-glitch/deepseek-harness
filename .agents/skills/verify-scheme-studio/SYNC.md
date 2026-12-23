# Pi navigation

The optional Pi links in `scheme-studio/index.html` are enabled by `serve.mjs` when `pi-routes.mjs` mounts both handlers. The isolated verify-qa-bot browser journey follows both links and checks the manifest, missing-template response, invalid GEO lookup and MIMIC session creation. All four route checks passed.

The gateway settings in `scheme-studio/README.md` pass through `pi-routes.mjs` to the workbench. A loopback Chromium check of the mounted handler followed `/login` to `/workbench/` without a token form and received a session snapshot. The default browser journey still required the workbench token.
