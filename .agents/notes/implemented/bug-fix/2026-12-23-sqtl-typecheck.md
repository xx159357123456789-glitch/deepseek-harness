# Agent Note: Keep SQTL host and client checks reproducible

Status: implemented

English | [中文](2026-12-23-sqtl-typecheck.zh.md)

## Problem

The connection, browser-files and gateway host projects compiled client-only files. The connector engine import broke when TypeScript emitted JavaScript under `lib/types`. The client project omitted browser-files and two manifest generators. The Markdown parser and its extensions resolved incompatible micromark declarations.

## Decision

The host projects leave browser code to their client projects. The host imports the vendored engine through its local package. The client references the browser-files client project and lists both generators. The lockfile resolves one compatible micromark type package. Test fixtures include required provenance. The desktop gateway publisher and version reader support the optional local-service record covered by the desktop tests.

## Alternatives considered

**Copying the engine into the output directory** would duplicate the local package. **Making provenance optional** would allow incomplete results from producers that always capture the source and query.

## Consequences

A frozen install supplies the same engine to source tests and the built bridge. The client check still requires remote declarations from the host build. Installer-only publication preserves the original version document.
