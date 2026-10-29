---
description: "Authorize browser-local folders for bounded reads and individually confirmed new text exports, without uploading whole files or exposing server paths."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-browser-files

English | [中文](README.zh.md)

## Summary

Choose separate local read and write folders in a secure Chrome or Edge browser, review each operation, and revoke access at any time. File handles stay in that browser and expire on reload or disconnection. Approved read portions are sent to the server/model and recorded in the current session; this is not private local computation or a multi-user account-isolation system.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The taolu bundle mounts the service once; its presets mount the separate [tool consumer](../../taolu/tool-browser-files/README.md). The composer gains independent read and write buttons plus grant management. A folder selection reads no content and sends no prompt. Explicitly add its safe grant description to your question, then send the question normally; never send the private connection credentials.

The browser displays each requested path, read byte window, or complete export text and requires a one-use acknowledgement. Declining does not perform I/O. Write exports use a fresh UUID-suffixed basename and support txt, md, csv, tsv, json, and log text only. Revocation removes browser handles immediately; refresh, stream termination, and Agent disposal revoke host authority. Reconnect requires fresh authorization.

| Field | Default | Meaning |
|---|---|---|
| `maxReadBytes` | 65536 | Largest byte window; total file size is not loaded. |
| `maxWriteBytes` | 1048576 | Largest UTF-8 report. |
| `maxEntries` | 100 | Entries in one directory level; omission is reported. |
| `maxPathChars` | 1024 | Relative-path character cap. |
| `requestTimeoutMs` | 120000 | Owner-confirmation and operation deadline. |
| `maxChannels` | 64 | Concurrent browser connection limit. |
| `maxPendingPerChannel` | 4 | Pending requests plus queued cancellations. |
| `channelOpenTimeoutMs` | 30000 | Deadline to attach a fresh private stream. |

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host broker owns short-lived channel credentials, exact live root-Agent grants, and bounded pending operations. A self-mounted generated Remote contribution carries a dedicated private stream and replies; generic broadcast/replayed interaction events are not used. The browser runtime alone owns directory handles, rechecks authority before I/O, and publishes only viewing snapshots. See [the broker](src/broker.ts), [browser runtime](src/client/runtime.ts), and [bounded I/O](src/client/filesystem.ts).

No runtime invariant companion is published: operation admission and reply settlement check the single broker registry directly, while browser handles intentionally remain a separate remote authority rather than a synchronized durable projection.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Web Client architecture](../../../docs/subsystems/web-client.md) — presentation and transport ownership.
- [Tool consumer](../../taolu/tool-browser-files/README.md) — model-visible calls and results.
- [Decision](../../../.agents/notes/implemented/feature/2026-10-29-browser-local-folder-authorization.md) — private routing and approval trade-offs.

<a id="model-experience"></a>
## Model Experience

None, as this service registers no model tools or prompt sections; its preset-scoped tool consumer owns the logged schemas and results.

#### KV Cache effect

None; selecting a browser folder does not alter the tool catalog or inject prompt text.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- HTTPS and a supporting Chrome/Edge browser are required; an unsupported browser is not redirected to server filesystem access.
- A shared website login and shared sessions are not per-person privacy isolation. Approved read results remain in server/model/session history after revocation.
- Browser APIs lack an OS-wide atomic create-new operation. Fresh random names, existence checks, and exclusive browser writers avoid deliberate replacement, not every external filesystem race. An interrupted export may leave an empty file; a committed file cannot be undone, and writes are never retried automatically.
- This provides bounded inspection and text export, not local program execution, binary report generation, or whole-10GB sequencing analysis. Native user-folder picker approval requires manual verification in the target browser.

<a id="dev-note"></a>
### Dev Note

None.
