---
description: "Request owner-confirmed browser-local directory listings, bounded file byte windows, and fresh UTF-8 report exports from an Agent preset."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-browser-files

English | [中文](README.zh.md)

## Summary

Let an Agent inspect an explicitly authorized local folder or save a new text report through its owner's browser. Every operation waits for one-use confirmation in that browser. This avoids whole-file upload but still sends approved read portions to the server/model and session history; it does not run local programs or isolate shared website accounts.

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

The taolu bundle mounts these tools in each of its four Agent presets, not globally. The [browser authorization service](../../client/browser-files/README.md) is mounted once on the Host. The user chooses a read or separate write directory and explicitly adds its safe grant description to the composer draft before sending a question.

`browser_local_list` lists one bounded directory level. `browser_local_read` reads an individually confirmed byte window, defaulting to offset zero and at most 4096 bytes, with UTF-8 or base64 encoding. `browser_local_write_text` exports a bounded UTF-8 txt/md/csv/tsv/json/log report; the browser displays the complete text and fresh UUID-suffixed target before confirming. The actual output name is returned, without a server file location or editor action.

The browser must remain connected and display the original root Session. A different Session, delegated Agent, revoked handle, disconnected channel, deadline, declined confirmation, or inconsistent reply fails rather than falling back to the Host filesystem. Writes are not retried automatically.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The effect-owned [tool registrations](src/index.ts) validate the requested operation and delegate it to the shared broker. The broker authenticates its live channel and exact Agent grant, then the owner browser performs its separately confirmed operation. Ordinary tool calls and results provide durable model evidence; no browser handle or channel secret becomes Session state. No invariant companion is published because this stateless consumer performs no independent authority bookkeeping.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Browser authorization](../../client/browser-files/README.md) — UI, limits, revocation, and privacy.
- [Tools subsystem](../../../docs/subsystems/tools.md) — registration and execution.
- [Decision](../../../.agents/notes/implemented/feature/2026-10-29-browser-local-folder-authorization.md) — why private streams and per-operation consent are necessary.

<a id="model-experience"></a>
## Model Experience

### Browser-local tools

#### What the model sees

Three schemas require a grant id explicitly shared by the folder owner. Their descriptions distinguish browser-local relative paths from server paths, require per-operation owner confirmation, disclose server/model/session-history transfer, and refuse whole multi-GB sequencing analysis. Results are bounded JSON listings, byte-window metadata/content, or the actual exported basename and byte count; generic cards contain no Host file locations.

#### Token effect

The three schemas extend the catalog. Listings and byte windows are bounded by the service configuration; encoding and the surrounding JSON add tokens beyond raw file bytes. A user-added authorization description is ordinary draft text, sent only with the user's next submission.

#### KV Cache effect

The plugin adds no system-prompt section. Granting or revoking a folder does not change the tool schemas; mounting or unmounting the preset plugin changes the catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Approved content is logged in the shared server Session. Per-person accounts and Session ACLs are not supplied here.
- Reads do not decompress sequencing archives or perform quality control. UTF-8 windows that split a character fail explicitly; base64 supports bounded binary inspection.
- Text export uses fresh filenames and checks existence, but browser APIs cannot guarantee OS-wide atomic create-new against another local program. A committed file survives cancellation, and uncertain outcomes require local inspection before a new attempt.

<a id="dev-note"></a>
### Dev Note

None.
