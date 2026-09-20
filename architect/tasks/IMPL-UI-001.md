# Task Card IMPL-UI-001: Taolu Three-Column UI

Status: blocked on accepted IMPL-GBD-001 Host contract.

## Objective and value

Add the approved Taolu UI to the existing DSH Web shell: a compact module entry in the left sidebar opens a Session-scoped right panel containing supported controls, conclusion, limitations, evidence, query record, and artifacts while the center Conversation remains mounted.

## Sources

- Confirmed UI behavior: [`../ui-spec.md`](../ui-spec.md).
- Confirmed requirements: `REQ-UI-001` through `REQ-UI-005` and `REQ-INCR-001` in [`../requirements.md`](../requirements.md).
- Proposed decision: [Taolu research workbench Agent Note](../../.agents/notes/proposed/feature/2026-09-11-taolu-research-workbench.md).
- DSH anchors: `sidebar.footer.action`, `ctx.sidebarRightTabs`, `sidebar.right.pane.tab`, `useProjection`, and the package rules under `packages/client/AGENTS.md`.

## Interface contract

- Register a footer module entry through `ctx.slots.inject('sidebar.footer.action', ...)` and render usable wide and collapsed states.
- Register one right-Sidebar page kind through `ctx.sidebarRightTabs.register(...)` and `ctx.slots.inject('sidebar.right.pane.tab', ...)`.
- Do not register a guide entry. A user module action opens the page through `ctx.sidebarRight.openTab` and does not call `ctx.layout.selectPanel`.
- The first executable module is `gbd`. Bibliometrics, network pharmacology, and GEO may render explicit unavailable states but expose no executable fields or results.
- GBD controls contain only disease/topic and the table-plus-PubMed verification mode. Unsupported dimensions are absent or marked unavailable and cannot be submitted.
- The shortcut action submits a localized user message through the same Session input path as the center composer. It does not call the Host provider, tool executor, Remote, or HTTP directly.
- The right panel reads the accepted GBD projection with `useProjection`; it never parses assistant prose or treats Client persistence as business truth.
- Empty, running, conditional, no-match, completed, failed, cancelled, interrupted, and source-unavailable presentations use icon plus text and preserve their distinct meanings.
- No Session means no right panel; the left entry remains disabled or creates/selects a Session only through existing Workspace navigation semantics.

## Visual contract

Use the approved warm-white, forest-green, dark-teal, muted gray-green, and amber-caution direction through existing semantic tokens or a Taolu theme owner. Use CSS Modules, no literal product colors in components, no Tailwind, no gradients, no large charts, and minimal shadows. The center transcript must not duplicate evidence details.

## Allowed files

- `packages/client/ui-taolu-research/`
- `packages/bundle/taolu-web/cordis.patch.yml`
- `packages/bundle/taolu-web/package.json`
- `packages/bundle/taolu-web/README.md`, `packages/bundle/taolu-web/README.zh.md`, `packages/bundle/taolu-web/README.i18n.yaml`
- `packages/client/README.md`, `packages/client/README.zh.md`, `packages/client/README.i18n.yaml`
- `tsconfig.client.json`, `tsconfig.json`
- `pnpm-lock.yaml`
- `apps/web/tests/taolu-research-workbench.e2e.ts`
- `apps/web/tests/expected/taolu-research-workbench/`

Do not modify `ui-layout`, `ui-sidebar`, `ui-sidebar-right`, `ui-conversation`, `ui-chat`, `api/session-controller`, `apps/web/src`, or standard Web bundle files.

## Required tests and evidence

- Component tests cover expanded/collapsed entry, right-page opening, supported/unsupported modules, all result states, keyboard access, localized copy, and shortcut submission.
- A REAL client composition test includes standard Web plus the Taolu bundle and proves the plugin registers and disposes without pending fibers.
- A keyless browser scenario verifies the three columns, center retention, module-to-panel behavior, empty/unavailable states, and responsive/fullscreen access without fabricated evidence.
- After a real IMPL-GBD-001 run, a real browser check verifies the projection, refresh/reconnect display, and exact source metadata.
- Run `pnpm run test:gui`, `DSH_SNAPSHOT=replay pnpm run test:web`, locale ownership, client package/dependency/domain checks, focused typecheck, documentation pairing, and `git diff --check` as applicable.
- Record a truthful GIF from the reviewed tree with the repository skill. If a real model credential is unavailable, report the blocker and do not replace the required real-model GIF with fixture footage.

## Completion report

Report changed files, commands and exit codes, browser origin, real versus fixture evidence, GIF path/provenance, and any contract change request. Do not self-accept the task.

## Agent route

Implementation must use `deepseek-official/deepseek-flash`; no GPT route is authorized.
