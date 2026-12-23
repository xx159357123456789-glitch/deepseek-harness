# 售前方案台 verification map

This directory is the maintained source for verifying the user-facing behavior of the 售前方案台 (scheme-studio) web UI. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch the verify instance with `node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/launch-verify.mjs --fresh` (port 63443, data dir `D:/sqtl/.verify-data`, offline stubs on). Never drive an instance that was not started by this verification run.
- Run `node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/doctor.mjs 63443` and require `DOCTOR PASS`. The instance under test is NEVER the user entry 8143.
- STEP 1 shows only admitted templates (strict admission from the Feishu ledger snapshot, read-only; 17 of 54 as of 2026-12-02). Template availability follows that ledger — do not weaken a journey because a template is not admitted.
- The dataset SQLite starts EMPTY (fresh sandbox). Dataset-review/backfill journeys must not assume prior verification records.
- Browser work goes through BrowserOS neo: `name_session` your task first, open your own tab, close only your own tab.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer stable handles (element ids like `#genBtn`/`#fName`, structural classes like `.tpl[data-id]`, `.survey-entry`, `.geo-table tr[data-gse]`) over CSS text that may change with wording. Take handles from `snapshot` refs, never coordinates.
- Read outcomes through element text (`evaluate_in_page` over `#tplCount`, `#fillCount`, `#genNote`, `#genHint`, `#editorStatus`, `.dlg-count`), not screenshots.
- The offline stubs are part of the contract: journeys assert the stub messages instead of real model replies. `externalModelCalls: 0` belongs in every state file.
- Restore nothing and mutate nothing outside the sandbox: generated files land in `.verify-data/output/`; never clean up proof artifacts during teardown.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- Every artifact records the feature ID, entry point used, URL, port, and timestamp.
- UI proof = screenshot (`.png`) + accessibility snapshot (`.snapshot.txt`) via `helpers/neo-capture.mjs`, plus a state JSON with the element readings.
- Server-side side effects (files in `.verify-data/output/`) are verified on disk with byte sizes, alongside what is visible.
- Report an unreachable path with the attempted action and the unmet precondition. Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior, then exactly four H2 sections:

1. `Sub-features` — short IDs, one line each.
2. `How to get to it (user POV)` — every user entry point.
3. `Driving it with BrowserOS neo` — starts with `Preconditions:`, pairs each user action with the concrete handles and the observable result.
4. `Gotchas` — traps that waste or invalidate a run.

Keep implementation details out. Name only user paths, stable handles, required state, and observable proof.

## Features

- [Scheme design form](./scheme-design-form.md) — STEP 1 template pick, STEP 2 parameter fill, STEP 3 offline docx generation with preview and server-side artifact.
- [GEO dataset survey](./geo-survey.md) — AI 数据集调研 entry block, offline fallback search over the curated library + full index, three-state picks, backfill into dataset rows.
- [7+ MR catalogue and GTEx](./mr-modal.md) — two-outcome confirmation, cancel/reopen, two-request recommendation feedback, 48 tissues and separate GEO to DOCX.
- [Bibliometrics discipline gate](./lit-discipline.md) — nav switch to the literature board, topic counter, honest offline draft failure, and the no-query-before-confirm red line.

- 启用 Pi 的主站导航用 `node .agents/skills/verify-qa-bot/run.mjs` 验证。普通离线实例未挂载 Pi，入口隐藏。
- [SQTL BOT 工作台](./hermes-qa-demo.md) — 会话、附件、本机授权、文献检索、文档预览和下载。试用版另验历史收展、预览调宽、普通纠正、跨会话应用及撤销、项目隔离和客户稿边界。岗位身份、消息排版、实时工作过程按试用版分别验收。本机带教另验指定群在线消息与归档、五组案例、长期记忆，未通过不得当作正式功能。与旧答疑分开，正式站需有权登录，真实发送不属于离线验证。多人候选另验飞书本人授权、双设备隔离、团队审核与撤销、换号及同条答复连续导出 Word 和图片。模拟验收不算正式发布。

## Known gaps (honest scope)

The verify instance is offline by design, so these user paths are OUT of scope for offline journeys: real model replies (AI 起草/拆解主题词的合格草稿、AI 调研的意图识别), online NCBI 核验 (phenotype 在线查重与确认回填、数据集在线复核 `/api/dataset-review`), FAERS 内网真库查询, MIMIC 真实数据查询. Their offline behavior (honest error with the stub reason) is verifiable and belongs in the journeys' assertions.

The 7+ MR template has a two-outcome catalogue modal, GTEx multiselect and an independent GEO slot. Other five MR templates retain their original markers. Unresolved `[id]` / `[pmid]` ownership and the GTEx 10+ 38/48 discrepancy remain HOLD. The main layout still overflows at 390px; check it against the same-browser original-UI baseline rather than claiming a mobile layout fix.
