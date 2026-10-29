# Agent Note: Zero-workspace deployments provision the default workspace on mount

Status: implemented

English | [中文](2026-10-09-zero-workspace-auto-provision.zh.md)

## Problem

A fresh environment — a colleague's machine, a new home directory — could not get past the entry gate. With no workspace registered, the gate offers the directory step, whose 选择目录 button calls `uiWorkspace.pickDirectory()` and therefore the directory picker's `pick` verb. `pick` requires the `native` capability (`workspace-controller/src/directory-picker.ts` refuses with `directory-picker/unavailable` when the composed picker serves anything else), and the web composition mounts only the `browse` backend. On the web the button therefore always failed, and with the entry gate blocking the whole application the user simply could not get in.

## Decision

On mount, a zero-workspace deployment provisions the product's default workspace itself, over the capability the web composition actually serves: the browse verbs of the directory-picker Remote (user decision 2026-09-26, "converge on the official path" — the same Remote namespace and the same Workspace registration the shell's own flows use, not a parallel mechanism).

The layering follows the seat's existing split: the sequence lives in the plugin's `sidebar.settings` inject callback as a new `provisionWorkspace` verb on `EntryRootInjected`, and `EntryRoot.tsx` only fires it once per application lifetime (a `useRef` guard, the same pattern as the auto-entry above it) and displays the failure text the verb returns.

### The provisioning sequence and its three failure dispositions

`remote.directoryPicker.list(undefined)` (absent path lists the home directory; the listing's `home` field roots the default) → `createDirectory(home, 'taolu-workspace')` → `workspaces.create({ path })`. Every Remote return branches on `result.ok`, never try/catch; `workspaces.create` is the Client service face, which throws, so its failure is caught and worded. Three wire answers get their own disposition:

| Answer | Disposition |
|---|---|
| `directory-picker/exists` from `createDirectory` | Ignored: an existing default directory is the target as much as a fresh one, the refusal's `details.path` carries it, and Workspace registration is idempotent for the same path. |
| `directory-picker/unavailable` with `details.capability === 'native'` from `list` | Silent return: the desktop-native composition serves the pick verb, so the manual directory step works there and keeps its role; no error is shown. |
| Any other failure (list, createDirectory, or the registration) | The gate shows `entry.provisionFailed` from the locale dictionary with the wire message appended verbatim, and the directory step stays mounted as the fallback. |

The directory step's 选择目录 button stays wired to `pickDirectory()` — it is correct under the native composition and a known limitation under browse compositions (wiring it to an in-app browse dialog is out of scope). Once the registration lands, the workspace list follows and the existing auto-entry connects the new workspace and puts the default entry (售前) on its Session: the zero-click path ends inside a conversation.

## Alternatives considered

**Point 选择目录 at an in-app browse dialog.** Rejected by the user: larger, and the colleague still performs a manual step, which the "double-click and it works" goal rules out.

**Show an error for the native composition's `unavailable` answer.** The stop condition in the task plan names this directly: under the native composition the manual step works, so an error there would be a false alarm.

**Component-side provisioning.** Firing the Remote sequence from the component would leak service calls into the presentation layer; the seat's contract already routes every operation through the inject face, so the verb lives there and the component keeps to a guard and a prop call.

## Consequences

`inject` gains `remote.directoryPicker` (the ui-workspace convention: the sub-face follows its container), so every test bench that mounts this package's browser half provides the namespace — the shared `entry-dependencies.client.ts` stub carries it for the browser-plugin, brand, picker-selection, and theme suites, which never render the gate and only need the fiber to mount. The failure copy is one parameterized dictionary key in both locales, so `verify-client-ui-i18n` stays green. No new registration is added, so the README's registration count is unaffected.

## Testing

The entry-surface component spec flips its zero-workspace cases: mounting provisions (once per lifetime, proven across the store's choose/reset flip), a returned failure renders with the directory step still mounted, and a rejected verb surfaces its reason. The entry-step spec drives the real registration through recording doubles for the full matrix: the `list(undefined)` → `createDirectory(home, 'taolu-workspace')` → `workspaces.create({ path })` sequence in order, the `exists` continuation onto `details.path`, the native `unavailable` silence (no error, no registration, manual step intact), and each failure path's dictionary copy. `pnpm vitest run packages/client/ui-taolu-research` is 617 passing across 34 files, `pnpm run verify-client-ui-i18n` reports 0 violations, and the scoped coverage delta for the two touched sources is zero uncovered additions.
