# Agent Note: Browser-local folder authorization

Status: implemented

English | [中文](2026-10-29-browser-local-folder-authorization.zh.md)

## Problem

A cloud-hosted Agent cannot interpret a user's Windows path as permission to access that computer. Whole-file upload is unsuitable for lightweight inspection of multi-GB sequencing files, and a local export must not inherit permission to read a different folder or overwrite an existing report. The deployment's shared website login also supplies no trusted per-person prompt provenance.

## Decision

The [dual-face browser-files package](../../../../packages/client/browser-files/README.md) owns ephemeral local directory authorization, a dedicated private Remote stream, and exact live root-Agent grants. The [preset consumer](../../../../packages/taolu/tool-browser-files/README.md) supplies bounded list/read/new-text-export tools in each taolu preset. Browser handles and channel bearer secrets never enter Session state; only the user's explicit grant-description draft and ordinary tool calls/results reach the model.

Each read, listing, and write requires one-use confirmation in the authorizing browser. The displayed request identifies the selected directory, exact relative target and byte window, or complete write text and fresh UUID-suffixed output name. The browser rechecks grant, mode, Session, cancellation, and native permission before I/O. Disconnect, revoke, expiry, and Agent disposal invalidate pending authority; no stream or write is replayed automatically.

The generic forwarded interaction stream broadcasts requests and replays pending work to newly connected browsers, so it is not a browser-folder authority channel. This feature instead authenticates a one-watch private stream and every reply with a random nonlogged secret, binds grants to the exact Agent object, and rejects stale or foreign responses. Per-operation owner confirmation is necessary because ordinary Session prompts do not carry an authenticated initiating browser identity.

## Alternatives considered

**Reuse host directory-picker or filesystem paths.** Those APIs operate on the server and cannot establish browser-local authority. Browser operations traverse selected directory handles without resolving any server path.

**Reuse the general approval/question waterfall.** Its deliberate broadcast/replay semantics permit a different browser to observe or answer the request. A private feature-local stream preserves the existing general mechanism without weakening local authority.

**Treat folder permission as unattended read/write permission.** A collaborator using the shared account can address the same Session. Explicit one-use owner consent prevents silent local access, but does not isolate returned content after it enters shared server history.

**Promise atomic never-overwrite creation.** Browser File System Access has no portable OS-wide exclusive-create operation. Fresh random names, existence checks and exclusive browser writers avoid intentional clobbering; external writer races and post-commit disconnect ambiguity remain explicit limitations.

## Consequences

Approved content leaves the computer and remains in server/model/session history after revocation. Separate personal accounts and Session ACLs remain required before private multi-user use. HTTPS and a supporting Chrome/Edge browser are prerequisites. The feature supplies bounded inspection and text export, not local program execution or whole-file sequencing quality control.

The [generic upload decision](2026-08-26-generic-file-upload.md) remains active for durable full-file uploads; its rejection of a duplicate server-file reader does not cover files never uploaded to the Host. The [workspace-files organization](../architecture/2026-09-07-workspace-files-dual-face-package.md) remains active for server-owned previews. Neither record is superseded or archived.

## Verification

Broker and real scoped tool-registry tests cover foreign channels, mode/Agent/Session checks, bounded results, timeout/revoke/disconnect, stale replies and disposal. Browser tests exercise a fake 10GB file through bounded slices, declined operations, disconnect invalidation, complete export review and write commit/cancellation. The shipped Loader composition includes the tools only in presets. Native user-directory picker consent still requires a manual check in the target browser; a cancelled export can leave an empty new file and a committed export cannot be undone.
