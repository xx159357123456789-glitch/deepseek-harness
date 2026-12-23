# Agent Note: Browser-local workspace session routing

Status: implemented

English | [中文](2026-10-30-browser-local-workspace-routing.zh.md)

## Problem

A browser-selected folder and a server directory belong to different filesystems. The workspace UI needs a browser-local choice whose new Session can use ordinary text-file tools without granting that Session access to a similarly named folder, another Session's handle, or a Host path after failure.

## Decision

A workspace record carries `origin: 'host' | 'browser'` (schema-defaulted, so stored records parse unchanged). A browser workspace's `path` is an opaque `browser://workspace/<uuid>` URI — never realpath'd; the folder label is its only host-visible fact. Session creation with a browser workspace uses that URI as cwd and skips the host project-directory `mkdir`; the registry's header index and attach validation compare the URI verbatim.

`FileSystem.resolve` accepts an opaque calling actor, and the file tools pass their Agent. A resolved browser target retains that call's Agent and workspace identity instead of using a mutable workspace-wide last-caller record. The browser-files broker checks the exact live Agent, Session, workspace identity, mode, and private channel; folder labels do not identify authority. Supported metadata, bounded text reads, and new text writes require browser confirmation. The sandbox mode remains effective: `read-only` denies mutations. Unsupported browser operations and missing, revoked, or disconnected authority fail closed instead of delegating to Host file operations.

The client selects the directory before granting Session access. Its runtime keeps the handle privately while the Workspace and target Session are created and selected, then binds the read/write authority to that exact target. A failed partial grant is revoked rather than retained. Handles and private channel credentials are not persisted as Session data or shared with the model. Workspace navigation remains available without a Host directory-picker namespace; taolu composes the browser-local flow into its existing workspace-add entry.

## Alternatives considered

**Route through a dedicated `browser://` FileSystem backend.** A separate backend cannot see the calling session's cwd through the single `ctx.fs` seat; the actor option keeps routing inside the mounted sandboxed backend.

**Use only the explicit `browser_local_*` tools.** These tools remain available for separately authorized reads and report-copy exports, but they do not provide the ordinary-file-tool workspace workflow. Their UUID-suffixed export semantics remain separate from ordinary workspace writes.

**Fall back to host paths when no grant is live.** Rejected by the user ruling: revocation, disconnect, and out-of-bounds paths must fail loudly.

## Consequences

Ordinary browser-workspace writes create at the requested relative path or fail; they must not report a randomly renamed export as that path. Replacement, editing, unsupported streamed reads, and local program execution are outside this bounded file workflow. Browser APIs do not guarantee atomic create-new against arbitrary external processes. Previously approved content remains in server/model/Session history after authority is revoked. Existing Host workspace records and the separate authorization controls remain available.

## Verification

Browser-workspace session adoption and the ordinary-file-tool read/write roundtrip do not yet have completed end-to-end acceptance evidence. The [recorded focused baseline](../../../../architect/audits/LOCALWS-BASELINE.md) includes operating-system symlink failures and is not proof of product acceptance. Real Chrome/Edge folder selection and per-operation confirmation remain unverified.
