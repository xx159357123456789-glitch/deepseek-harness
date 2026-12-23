# Pi navigation

With both Pi handlers mounted, Chromium confirmed that `scheme-studio/index.html` shows only 方案答疑bot under 方案设计 and retains AI 自由问. The verify-qa-bot journey follows the link to employee login, opens `/workbench/` directly and checks the manifest, missing-template response, invalid GEO lookup and MIMIC session creation. All four route checks passed.

The gateway settings in `scheme-studio/README.md` pass through `pi-routes.mjs` to the workbench. A loopback Chromium check of the mounted handler followed `/login` to `/workbench/` without a token form and received a session snapshot. The default browser journey still required the workbench token.
