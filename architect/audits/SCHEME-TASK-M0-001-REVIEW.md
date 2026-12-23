# SCHEME-TASK-M0-001 — implementation and review evidence

## Scope

The M0 source increment adds a Session-owned scheme task and a structured route-confirmation workspace. Host and preset entries are separate. No agent-loop, tool scheduler, Session persistence implementation, original Feishu table, or template corpus is edited by this increment.

## Review disposition

- The initial independent architecture review did not accept the complete original plan: it recommended reducing the scope. The frozen plan's accepted label overstates that review. This record preserves the actual outcome rather than changing the frozen plan.
- The work keeps structured AI candidates and persisted human confirmation because those are the authorized vertical slice. Research, template binding, exports, and a generic task engine remain outside it.
- The read-only UI review by GLM-5.3-Flash found empty-result retry was unavailable. Both Host and UI now permit that retry.
- Its concern about a post-flush cancellation check leaving the same run active is not reproduced: the check rejects only when that run is already closed or replaced. The guard remains to prevent dispatching cancelled work.
- Slot priority replacement is a documented DSH mechanism. A composition test checks that the task callbacks bind the addressed Session when the namespace appears; the original template page remains available without it.

## Evidence and limits

Focused package, type, bundle, and browser-state evidence is collected under the ignored local scheme-task review artifacts. Browser previews render production components with labeled sample data; they are not live research results.

The existing product at port 3180 refuses Session creation because the running resolver cannot resolve the new scheme-task agent entry and two other preset plugins. Port 3080 requires its authenticated browser URL. No replacement server is started and neither instance is restarted by this increment. A successful component or package check is not a successful live-deployment acceptance.

The shared compiler build has dependency diagnostics outside this increment. A keyless CLI recorded-session/browser replay remains outstanding until the deployed profile can load its dependency closure. Do not report that gate as passed.
