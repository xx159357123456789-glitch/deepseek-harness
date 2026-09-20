# Review Card REVIEW-INCR-001: Taolu UI and GBD Slice

Status: pending both implementation tasks.

## Reviewer independence

The reviewer is read-only, did not implement either task, and must use `deepseek-official/deepseek-flash`.

## Review inputs

- Frozen baselines and `architect_scope_check` output for each implementation task.
- Actual repository diff, source, tests, built artifacts, real-source evidence, browser evidence, and GIF provenance.
- [`../ui-spec.md`](../ui-spec.md), [`IMPL-GBD-001.md`](IMPL-GBD-001.md), and [`IMPL-UI-001.md`](IMPL-UI-001.md).

## Blocking checks

- HEAD moved after a baseline, or any file changed outside the allowed task scope.
- Another runtime, direct Client-to-provider path, Agent Loop modification, rightbar replacement, assistant-prose parsing, fabricated evidence, or unsupported GBD dimension control.
- Missing durable source for a displayed conclusion, evidence item, query record, status, or artifact.
- Failure, cancellation, interruption, no-match, and PubMed-unavailable states collapse into one misleading result.
- Missing focused tests, REAL composition evidence, locale ownership, replay Web check, or required GUI evidence.

## Impact analysis

Trace the profile and preset boot, tool registration, model call, workbook read, PubMed request, cancellation, `tool/result.meta`, Session projection, Client projection store, left module action, right page rendering, shortcut submission, refresh, reconnect, and teardown. Verify retry ownership, bounds, path trust, external-link safety, and data/credential exclusion.

## Verdict

Return exactly one of: acceptable, changes required, blocked, or risk acceptance required. Every finding includes priority, exact anchor, observed behavior, required behavior, reproduction or validation method, and allowed remediation scope. Only the user may accept residual risk.
