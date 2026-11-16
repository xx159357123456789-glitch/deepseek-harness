---
description: "Lightweight relevance tagging: rule-first classification against the user's AI direction, one-call model fallback, ledger table"
kind: "package-group"
---

# kb/tagging

English | [中文](README.zh.md)

## Summary

Relevance tagging at ingest time (M3 task D, lightweight). Rules run first against the user's AI-application direction: course subjects (math, history, school lessons) tag low, AI-direction material tags high. **Both verdicts read only the title and topics — the identity fields — never the interpretation**: the briefing is model-generated against a template that mentions AI 应用开发者, so its prose tags nearly everything (observed on example.com), and subject words inside a briefing must not tag low either. Ambiguous subject words (数学, 物理) tag low only beside a course-context marker; short ASCII terms ('ai', 'gpt', 'rag') match on word boundaries, not substrings. Unconfident inputs fall back to exactly one model call; every tag carries a one-sentence reason, a `basis` of `rule` or `model`, and lands in the `relevance_tags` ledger. Tagging failures leave the record untagged and reported — never guessed.

## Table of Contents

- [Public surface](#public-surface)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

<a id="public-surface"></a>
## Public surface

| Export | Role |
|---|---|
| `classifyByRules` | The rule pass; returns null when not confident |
| `classifyByModel` | The one-call fallback; fails loud on an unparseable reply |
| `saveRelevanceTag` / `getRelevanceTag` / `listRelevanceTags` | Ledger writes and reads (upsert on source id) |
| `tagFromVerdict` | Shared tag construction |

<a id="related-documentation"></a>
## Related documentation

- Milestone spec: `architect/specs/KB-M3-001.md` (task D; ledger visible)
- Pipeline wiring: `packages/kb/pipeline` (`tagRecord`, `cli.ts tag`/`tags`)

<a id="dev-note"></a>
## Dev Note

- The two regression cases (interpretation-mention must not tag low; title course words stay low even when the briefing mentions AI) are fixed tests, not tunables.
- The model fallback reads its key from the pipeline's declared `apiKeyEnv`; without it the CLI leaves the record untagged and states why.
