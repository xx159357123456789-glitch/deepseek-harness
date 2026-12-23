---
name: verify-scheme-studio
description: "Drive the 售前方案台 (scheme-studio web UI) in D:/sqtl — launch a fully isolated offline verify instance on port 63443 with a sandbox data dir, doctor-check it is OUR instance (never the user entry 8143), act as a user through BrowserOS neo, drop screenshot+state proofs into .proofs/, and tear down only what you started. Use for any UI change to scheme-studio that needs user-path evidence before handoff."
---

# Verify 售前方案台（scheme-studio）

Drive the scheme-studio web UI (`D:/sqtl/scheme-studio`, `node serve.mjs`, zero-dependency static server + JSON API): launch a disposable instance, prove it is ours, act as a user, capture evidence an auditor can trust.

Three facts that shape everything below:

- **The user's real instance is port 8143** (per `D:/pm/PRODUCTS.md`, the唯一用户入口, live data, PID owned by the user's session). A verification run NEVER drives 8143, never kills it, and never pretends to be it. Everything below targets the isolated verify instance on **63443**.
- **The verify instance runs fully offline by injection.** `helpers/launch-verify.mjs` passes `createApp` opts that the product itself exposes for tests: an `llmFactory` stub whose `chat()` always throws「验证实例已禁用模型调用（verify-scheme-studio 离线桩）」, refuse-stubs on PubMed/FAERS/在线数据集核验/台账刷新, and MIMIC PG credentials cleared (data queries degrade to the product's own `DB_NOT_CONFIGURED`). Consequences you can assert on: `POST /api/geo-survey` returns `mode:"fallback"` (single-round search of the local curated library + full GEO index — real local data, zero model calls), and every AI-only endpoint fails with an honest error naming the stub.
- **Data isolation is structural.** The dataset SQLite points at a fresh empty file under `D:/sqtl/.verify-data/` (the product creates tables on open); the curated library (`D:/sqtl/assets/GEO/curated-library.jsonl`, ~3.2k rows) and the full GEO index (`D:/claude/taolu/assets/GEO/geo-datasets.jsonl`, ~133MB) load from their product-default paths READ-ONLY. The product DB `scheme-studio/data/dataset-preferred.sqlite` is never referenced, copied, or opened.

## Launch

Work from anywhere (helpers locate the repo root themselves). Run in the background; do not block on it.

```bash
node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/launch-verify.mjs --fresh
```

1. `--fresh` wipes `.verify-data` first (verification data only — the script refuses data dirs outside `D:/sqtl` and any path inside `scheme-studio/`). Use `--fresh` for a clean journey; omit it only to keep data between runs (e.g. verifying persistence across restart).
2. **Ready signal** (stdout): `SQTL-VERIFY READY http://127.0.0.1:63443/`, followed by the product's own startup lines — `[curated] 精选库已加载：…条有效`, `[activity-tags] 台账已加载：…`, `[admission] STEP1 准入（严格）：…准入模板 N/54`. Admission is strict (product default), so STEP 1 shows only admitted templates (17 as of 2026-12-02); this is expected, not a bug.
3. The launcher writes `.verify-data/instance.json` (`port`/`pid`/`dataDir`/`startedAt`) — the Doctor's identity anchor. After a successful generation, generated docx files land in `.verify-data/output/`, never in the product's `scheme-studio/output/`.
4. **Port conflicts:** if 63443 is taken the launcher exits with `SQTL-VERIFY ERROR: port … is in use`. Never kill the occupier (it may be another agent's instance or a live service). Restart with `SQTL_VERIFY_PORT=<neighbor>` (avoid 8143/61435/62462/3195/4273/4300/8443 — the launcher hard-refuses these) and record the change in the run report. Doctor takes the same port as its argument.
5. The launcher imports the LIVE product tree (`scheme-studio/serve.mjs`, `app.js` are served as-is). If another agent is mid-edit on those files, a failed launch looks like an import error — report it, do not patch business code.
6. Teardown is in Cleanup below; run it after every iteration, including failed ones (stranded ports break the next run).

## Doctor

One read-only check before every drive, and again whenever anything looks off:

```bash
node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/doctor.mjs 63443
```

`DOCTOR PASS` (exit 0) asserts all four: the launcher's marker exists and names THIS port; the port's LISTENING pid equals the marker's pid (so the instance did not die and the port was not stolen); `GET /` carries the title「售前方案台 · 方案设计」; `/api/manifest` is a non-empty template array; plus an informational read of `/api/activity-tags`. All GETs — no login, no state change.

**Anything else, refuse to drive and say why in the report.** Non-zero exit prints `DOCTOR REFUSE:` with the reason. Pointing the doctor at 8143 (or at a port with no marker) must refuse — that is the negative check proving the doctor can tell our instance from the user's.

## Drive

Use the BrowserOS neo MCP tools (`mcp__browseros-neo__name_session`, `tabs`, `navigate`, `snapshot`, `act`, `wait`, `evaluate_in_page`, `screenshot`). Before opening anything: `name_session` with your task label, then `tabs action="list"` to learn the current layout, then open YOUR OWN new tab — never touch other agents' or the user's pages, and at the end close only the tab(s) you opened.

Journey skeleton (full worked journeys live in `features/`; read the index first):

1. `tabs action="new"` with url `http://127.0.0.1:63443/` → snapshot. Assert the sidebar brand「售前方案台」and STEP 1 grid visible (`#tplGrid` cards, `#tplCount` text「命中 N / 共 54 个套路」— N follows strict admission).
2. Never click by coordinates: act on refs from `snapshot`, preferring stable handles from the tables in `features/` (ids like `#genBtn`, `#fName`, classes like `.tpl[data-id]`, `.survey-entry`, `.geo-table tr[data-gse]`).
3. Read state through element text via `evaluate_in_page` (`textContent` of `#tplCount`, `#fillCount`, `#genNote`, `#genHint`, `#editorStatus`, `.dlg-count`, dataset row inputs) — never through screenshots alone.
4. Offline anchors: the survey dialog's strategy line `.geo-strategy.fallback` must contain「AI 识别失败，已用普通检索」and the stub text「验证实例已禁用模型调用」; the literature board's「确认并检索」button (`#litRunBtn`) must stay disabled until a draft exists. `externalModelCalls` is 0 for every journey; say so in each state file.
5. Downloads triggered by「生成方案」go to the browser's download flow; the durable artifact is the server-side file under `.verify-data/output/` — assert it on disk (path, byte size) as the side-effect proof.

Do not inject state with DOM writes; `evaluate_in_page` is for reading, user actions are for changing.

## Evidence

Proofs go to `D:/sqtl/.proofs/verify-scheme-studio/<run-id>/` (create on demand; survives cleanup). One proof set per journey:

- **Screenshot(s)** of the action and the resulting state (dialog with results, backfilled form, generation note) — persist with the capture helper, which writes `.png` + `.snapshot.txt` pairs:

  ```bash
  node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/neo-capture.mjs <pageId> <dir>/feature-name
  ```

  (It refuses to overwrite — `wx` mode — so use fresh prefixes; the interactive `screenshot` tool is for your own reading, not for the archive.)
- **State text** (`<feature>-state.json`): the element readings from Drive step 3, plus URL, port, doctor summary, timestamp, which selectors/actions were used, `externalModelCalls: 0`, and the offline anchors asserted. Action + resulting state, not just the final screen.
- **Real artifacts** when the feature produces files: a generation journey must show the docx on disk under `.verify-data/output/` with its byte size matching `#genNote` — "button showed success" is not evidence.
- **Real user path only**: click what a user clicks. Read-only API GETs are allowed for byte-level assertions the UI can't show, and must be labelled as such in the state file.

## Cleanup

1. Kill **only the instance you launched**, by port→pid, and only if the pid equals the launcher's marker:
   ```bash
   pid=$(netstat -ano | grep ":63443" | grep LISTENING | awk '{print $NF}' | head -1)
   marker=$(node -e "console.log(require('D:/sqtl/.verify-data/instance.json').pid)")
   [ "$pid" = "$marker" ] && taskkill //PID $pid //F
   sleep 1; curl -s -o /dev/null --max-time 2 http://127.0.0.1:63443/ || echo "port 63443 free"
   ```
   Never kill by process name; never touch 8143/62462/61435 or any process you did not start.
2. `D:/sqtl/.verify-data` may stay (disposable; next `--fresh` wipes it; a stale `instance.json` makes the doctor refuse — by design). Never delete or open `D:/sqtl/scheme-studio/data/`.
3. **Never delete `D:/sqtl/.proofs/`.** After teardown, list your run dir and confirm every evidence file is still there — a cleanup that eats the proof fails the run.
4. Close only the browser tab(s) you opened (`tabs action="close"` with your page id).

## Helpers

All under `D:/sqtl/.agents/skills/verify-scheme-studio/helpers/` (verification scaffolding, not business code):

- `launch-verify.mjs [--fresh]` — isolated offline instance; env `SQTL_VERIFY_PORT` / `SQTL_VERIFY_DATA`; stdout `SQTL-VERIFY READY <url>`; writes `.verify-data/instance.json`.
- `doctor.mjs [port]` — the four-gate read-only doctor; exit 0 = drive, `DOCTOR REFUSE:` = don't.
- `neo-capture.mjs <pageId> <prefix>` — persist one neo page's snapshot + screenshot as evidence files (read-only against the page).
- `--help` is not wired; this file is the documentation.

## Feature map

`features/README.md` is the maintained index; one file per user-facing feature with the four standard sections. Read the index before driving, then follow the matching feature file as the recipe. After any UI change, update the map — a stale map poisons every later run.
