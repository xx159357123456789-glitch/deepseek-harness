---
description: "Personal memory store: three separated epistemic sources, topic-keyed lifecycle, restart-stable corrections"
kind: "package-group"
---

# kb/memory

English | [中文](README.zh.md)

## Summary

The personal memory layer (M3 task B). One `memories` row per entry with an entry kind (preference/correction/fact/goal), the epistemic source (user-statement / author-view / model-inference) as its own field that never merges, a topic replacement key, origin evidence, effective time, and a current/superseded lifecycle. `addMemory` supersedes every same-topic current entry in one transaction, so a correction takes effect on the very next read and survives restarts — SQLite is the only authority and reads never consult in-memory state. Superseded rows are retained as evidence, never deleted. User statements render as "未经核实" in the model-facing formatting; they execute as preferences but are never auto-promoted to verified facts.

**Source-composition guard**: replacing a current entry of a different epistemic source is refused unless the replacement is a `correction` with non-empty evidence — a model inference can never silently displace a user statement (or the reverse), on the topic path or through `correctMemory`'s exact-entry path.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `KbMemoryStore.addMemory` | Record one entry; same-topic currents are superseded in the same transaction |
| `KbMemoryStore.correctMemory` | Explicit correction of one entry by id |
| `KbMemoryStore.listActive` / `listAll` / `getMemory` | Current entries (what the next answer must respect) and the retained evidence |
| `KbMemoryStore.formatActiveMemories` | Model-facing block with per-entry source labels |

<a id="related-documentation"></a>
## Related documentation

- Milestone spec: `architect/specs/KB-M3-001.md` (task B, R10)
- Handover principles: §6/§7 (user statements are not auto-verified facts)

<a id="dev-note"></a>
## Dev Note

- The restart-stability test reopens the data root through a fresh store handle to prove persistence, not process memory.
- `topic` matching is exact-string; callers own the topic vocabulary (e.g. `briefing-style`, `fact:vector-db`).
