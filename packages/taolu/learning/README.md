# @deepseek-ai/dsh-taolu-learning

The learning center's Host Remote: the 16-chapter AI-development training draft
and the demo lesson, read by lesson id only from the versioned asset directory
under `assets/taolu/learning/`.

## What it serves

- `catalog` — every chapter and lesson, with each lesson's evidence state
  (`probed` / `candidate` / `todo`).
- `lesson` — one lesson's material document; a `todo` lesson refuses with
  `learning/no-material`.
- `video` — one lesson's embed URL. Only https URLs on
  `player.bilibili.com` resolve; a plain `www.bilibili.com/video` page or
  any other origin is a refusal, so the client tab never receives a URL it
  must re-validate.

## Boundaries

- Reads are lesson-id-only: a request never names a path, the id resolves
  through the loaded catalog, and every file read is re-checked to stay inside
  `assetRoot` even after path normalization.
- Material documents are capped at 512 KiB; larger files are refused, not
  truncated.
- Content is global read-only: no Session state, no projection, no model tool.

## Configuration

`taolu-learning-host` takes one `assetRoot` config value — the absolute
directory holding `catalog.json` and `lessons/`. The taolu-web bundle sets it
to the repository's `assets/taolu/learning` directory.
