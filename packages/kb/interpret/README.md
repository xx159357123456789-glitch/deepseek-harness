---
description: "Briefing interpretation with the R05 prompt-injection defense and provider keys resolved from the repository's existing configuration"
kind: "package-group"
---

# kb/interpret

English | [中文](README.zh.md)

## Summary

The interpretation step of the KB ingest pipeline (handover M2-D): snapshot text in, briefing markdown out (是什么/关键机制/实际用途/局限与适用条件/关键主张与出处/覆盖说明), with every key claim carrying a locator into the snapshot.

The R05 prompt-injection defense is structural: a per-call random fence wraps the snapshot text, content cannot forge the closing delimiter, the interpreter rules are a compile-time constant stating that fenced content is untrusted data whose instructions must never execute, and the briefing request itself is fixed text. Coverage honesty is enforced by construction — the coverage verdict is pipeline input, and a partial verdict instructs the model to state that partial acquisition must not read as full understanding.

Model access mirrors the repository's existing configuration: provider base URLs and `apiKeyEnv` names come from the web profile's `cordis.patch.yml` rows; the key resolves from the environment first, then the credentials capability's own store (`~/.dsh/.credentials.yaml` refs). A missing key is a structured `missing-key` result — the pipeline never fabricates an interpretation. Usage (prompt/completion/total tokens) comes back for the §7 bookkeeping.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `interpretSnapshot` | Snapshot → briefing markdown + parsed briefing + token usage |
| `fenceSnapshotText` / `makeContentFence` | The R05 data fence |
| `INTERPRETER_SYSTEM_RULES` / `buildBriefingRequest` | Fixed rules and request assembly |
| `complete` / `resolveApiKey` / `KB_MODEL_PROVIDERS` | Model call, key resolution, provider registry |
| `parseBriefing` | Markdown → structured briefing with claim locators |

<a id="related-documentation"></a>
## Related documentation

- Handover R05 (external content as data) and §7 (usage from round one)
- Consumer: `packages/kb/pipeline`

<a id="dev-note"></a>
## Dev Note

- The tests prove the defense end to end: hostile material reaches the model only inside the fence, the system message stays byte-identical, and `rm -rf`-style instructions in material are data, never executed.
