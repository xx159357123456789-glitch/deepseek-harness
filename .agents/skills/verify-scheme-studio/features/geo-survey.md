# GEO dataset survey (GEO数据调研 · AI 数据集调研)

From a template with a dataset group, the user writes a one-line research need and starts the AI survey. The server runs the agentic loop; in the verify instance the model stub makes it degrade (by product design) to a single-round keyword search over the local curated library + full GEO index — real local datasets come back, the dialog labels the degradation honestly. Picking rows and pressing 确认回填 starts the per-row ONLINE review the product requires before backfill; offline that review refuses honestly and nothing is backfilled.

## Sub-features

- `survey-entry` renders the「✦ AI 数据集调研」block under the dataset field of a template that has one, and refuses an empty need without sending a request.
- `survey-run` posts `/api/geo-survey` once and shows the waiting state, then the result table.
- `survey-offline-anchor` labels the degraded mode in the strategy line (fallback text names the offline stub).
- `survey-pick` supports per-target row classification (数据集 or 训练集/验证集/不用, matching the template's block kind) with a live count and enables「确认回填」only when at least one row is picked.
- `survey-review-gate` runs the per-row online review on confirm; offline it fails with the honest stub toast and backfills nothing (by design: 回填前必须在线复核).

## How to get to it (user POV)

- Only reachable from STEP 2 of a template with a dataset group parameter (`[数据集]`, `[单细胞数据集]`, `[疾病1训练集1]`-style). The entry is the block `.survey-entry` with textarea `.survey-entry-need` and button「开始 AI 调研」.
- Results appear in the dialog `.dlg-overlay .geo-panel` titled「AI 数据集调研 · 全部数据集」with table `.geo-table`, per-row pick buttons in `.geo-pick` (labels follow the block: 「数据集」+「不用」for a single block, 训练集/验证集/不用 for pair blocks), footer count `.dlg-count`, and buttons 取消 / 确认回填.

## Driving it with BrowserOS neo

Preconditions:

- Doctor passed on the verify port; a template with a dataset survey block is selected (「4+单细胞标靶通讯」, id `单细胞/4+单细胞标靶通讯`, has `[数据集]` — verified journey template).
- The 疾病 cell holds a disease word that exists in the local index (脓毒症 verified: 30 rows).

- **Reach the entry.** With the template selected, snapshot `#step2Form` and locate `.survey-entry`. Fill `.survey-entry-need` with a plain disease-word need, e.g.「脓毒症」.
- **Empty-need refusal (negative).** With 疾病 and the need box both empty, click「开始 AI 调研」: the block's error line `.survey-entry-err` appears with「请先填写疾病或研究需求，再点 AI 数据集调研」and NO dialog opens (client-side refusal, zero requests).
- **Start the survey.** Fill the need (and a 疾病 cell value), click「开始 AI 调研」. The dialog appears with the waiting line「AI 调研中…（识别需求 → 循环检索，最多 3 轮，通常十几秒）」. Wait for the strategy line: `wait` for text「AI 识别失败，已用普通检索」(verified: fallback returns in ~1s; 60s client budget is the ceiling).
- **Assert the offline anchor.** `.geo-strategy` carries class `fallback` and its text contains BOTH「AI 识别失败，已用普通检索」AND the stub reason「验证实例已禁用模型调用（verify-scheme-studio 离线桩）」. Rows render in `.geo-table tbody tr[data-gse]`; each row shows GSE id, 疾病, 物种, 组织, 测序类型, 分组, external links, and badges like「精选」(curated hits). Unverified-field badges must keep their「离线登记」labels — an honesty anchor.
- **Pick a row.** Click the row's classification button in `.geo-pick` (「数据集」on the verified single-block template). The button gains class `on`, the row's `data-pick` becomes the target key, `.dlg-count` reads「已选 1 / N 条」, and「确认回填」enables.
- **Confirm → honest offline refusal.** Click「确认回填」. The strategy line switches to「在线核验 1/1：<GSE>」and the review call hits the launcher's refuse-stub: a toast appears with「在线核验失败：验证实例已禁用在线数据集核验（verify-scheme-studio：仅本地离线路径）」, the dialog STAYS open, and the dataset row input remains empty. This is the product's own design (逐项在线复核后才回填) failing honestly offline — assert all four readings.
- **Close.** Click 取消: the dialog closes, the dataset row is still empty (nothing was faked).
- **Proof.** Capture the dialog-with-results state and the refusal state with `helpers/neo-capture.mjs` (`geo-survey-dialog`, `geo-survey-offline-refusal`), and write `geo-survey-state.json` with the strategy text, row count, picked row + `data-pick`, `.dlg-count` text, the confirm-time strategy line, the toast text, the post-cancel dataset value, and `externalModelCalls: 0`. The server log line `[geo-survey] {"event":"geo-survey","mode":"fallback",…}` in the launcher output is corroborating evidence — copy it into the state file.

## Gotchas

- The need text drives hard filters: constraints words like 临床/预后/随访/分组 in the need (or real form values) are applied as scan constraints and can honestly return ZERO rows against the local index (verified with「脓毒症，要有临床信息和预后随访」→ 0 rows). Use a plain disease-word need for the populated-table journey; a zero-row dialog under strict constraints is honest behavior, not a bug — assert the fallback line still shows.
- The survey controller caches results per (template, need, values): re-running with the same need shows the cached table instantly with saved picks. Change the need text (or restart `--fresh`) to force a fresh request.
- The strategy line is the ONLY honest place that says the AI part did not run. A green result table without the fallback text would mean the stub failed — stop and doctor again.
- 「确认回填」offline never backfills: the review gate refuses first. Do not judge the journey by the dataset row staying empty — that emptiness IS the honest result; the toast text is the assertion.
- Closing the dialog mid-run does NOT abort the request (background completion with「● 调研已完成，点击查看」hint at the entry block) — account for this when re-driving quickly.
- 客户端总超时 60s: if the waiting state outlives it, the dialog shows an error line; re-check the launcher log for `[geo-survey]` traces before re-driving.
- Switching the selected template between survey and confirm aborts the flow with「方案已切换，请重新调研」— by design.
