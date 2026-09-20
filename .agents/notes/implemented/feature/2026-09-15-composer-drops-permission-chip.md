# Agent Note: The composer drops its permission chip

Status: implemented

English | [中文](2026-09-15-composer-drops-permission-chip.zh.md)

## Problem

The composer's tool row carried a permission chip: `InputBar` read the `permissions` projection and rendered `PermissionSelect`, a `<select>`-like capsule that opened the preset menu, submitted `/permission <preset>` through the command face, and gated `danger-full-access` behind `RiskConfirmation`. The chip was hard-coded in the shell package, so no registration or priority could suppress it while the product wanted the row to hold only the message controls. Its capability was already reachable twice: the `/permission` command registers the same switch, and `ui-permission-presets` registers a settings row for it. The chip also showed no permission state of its own — it restated the projection the host already owns.

## Decision

`InputBar` renders no permission control. The `accessSelect` element, its `PermissionSelect` import, its `useProjection('permissions')` read, and the now-unread `command` parameter are gone; `PermissionSelect.tsx`, `PermissionSelect.module.css`, and their orphaned `.select` rules are deleted. Nine locale keys that only `PermissionSelect` read are deleted in both languages: `input.accessMode`, `access.preset.readOnly`, `access.preset.workspaceWrite`, `access.preset.fullAccess`, `access.confirm.title`, `access.confirm.description`, `access.confirm.acknowledge`, `access.confirm.cancel`, and `access.confirm.enable`. The locale dictionary merges with the shared `common` dictionary, so the surviving `close` key still serves every remaining reader.

The `.row` size container stays: `ui-model-selection`'s `ModelSelect.module.css` queries the same anonymous container, and that module keeps its own stale comment about the deleted 460px cut, because an anonymous container's name is per-module and cannot be restated from another sheet.

`/permission` and the settings row remain the two permission surfaces, and the default policy remains `workspace-write`. Enforcement is unchanged: the host's permission presets own the projection and the command, so removing a client control removes presentation only. Unit coverage asserts that the tool row renders no button whose accessible name names a permission mode and that the mode cluster's first child is the plan chip; the recorded Web goldens and the three browser scenarios that drove the chip now drive the command path.

## Alternatives considered

**Hide the chip while the policy equals its default.** Smaller in the diff, but the chip would still appear and disappear under a user gesture that changes nothing visible elsewhere, and the shell would keep the component, its styles, and its copy for a state the user rarely reaches.

**Delete the chip but keep `PermissionSelect.tsx`.** The repository keeps no dead surface, and `InputBar` was the only consumer, so the component would be unreachable from every composition.

**Keep the `command` parameter in the composer entry.** The parameter is an entry input, but nothing in this package read it after the chip left, and the type checker treats an unread destructured parameter as an error rather than a warning.

## Consequences

The user loses the visible policy indicator and the one-click switch. Discovering the current policy now requires running `/permission` with no argument or opening settings, and `RiskConfirmation` no longer guards a full-access pick made from the composer. The change deletes code from a shell package, so a future sync with upstream DSH conflicts on `InputBar.tsx`.

The `permissions` projection keeps its host producer and its settings consumer, so `@deepseek-ai/dsh-permission-presets` remains a `devDependencies` edge of `ui-conversation` for its client type; the package's own tests no longer construct that projection value.
