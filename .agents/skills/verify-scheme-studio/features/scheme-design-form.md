# Scheme design form (方案设计表单)

The core three-step flow: pick an admitted template in STEP 1, fill its parameter cells in STEP 2, generate a real docx in STEP 3 — fully offline (generation is a local template-engine pass, no model involved). The right pane previews the template原文 before generation and the generated document after, and the generated file must exist on the server disk.

## Sub-features

- `design-filter` narrows the STEP 1 grid by name search and the two ledger-driven filters, with honest counts.
- `design-pick` selects a template card, opens STEP 2 and loads the template preview in the right editor.
- `field-ownership` shows template-specific sources and hints. TCGA and MR identifiers do not offer GEO research. FAERS drug English name, trade name and generic name are three separate manual inputs.
- `design-fill` tracks fill progress (`#fillCount`) and enables「生成方案」only when every required cell is filled (`#genHint` names the missing ones).
- `design-generate` produces the docx, shows byte count, triggers download, swaps the right pane into generated mode, and writes the file under `.verify-data/output/`.

## How to get to it (user POV)

- 方案设计 is the default view (`#designMain` visible; nav item `#navDesign` marked active).
- STEP 1 (`#step1`): filter by 套路名 (`#fName`), 研究类型 (`#fType`), 数据方向/活动标签 (`#fSource`); pick a card in `#tplGrid`.
- STEP 2 (`#step2`): parameter cells render under `#cellGroups` (inputs carry `data-param`, dataset rows carry `data-role="base"|"extra"` and `data-group`).
- STEP 3 (`#step3`): file name `#docFilename`, generate button `#genBtn`.

## Driving it with BrowserOS neo

Preconditions:

- Doctor passed on the verify port (e.g. `http://127.0.0.1:63443/`), fresh launch, no template selected yet.
- Any admitted template works;「4+单细胞标靶通讯」(id `单细胞/4+单细胞标靶通讯`) is a small known-admitted card with a `[数据集]` row — good default for the worked journey.

- **Filter the grid.** Fill `#fName` with `单细胞`. Run an act fill on the input ref; `#tplCount` text updates to「命中 N / 共 54 个套路」and the grid re-renders to matching admitted cards.
- **Pick the template.** Click the card `#tplGrid .tpl` whose `<b>` text is `4+单细胞标靶通讯` (cards carry `role="button"` and `data-id`; snapshot gives the ref). The card gains class `selected`; `#step2Empty` hides and `#cellGroups` renders that template's cells; the right pane loads the template preview (`#editorBadge` shows「模板原文预览 · 绿色=待程序替换字段」, `#editorStatus` ends with「填写参数点「生成方案」后生成可保存的方案」).
- **Fill required cells.** Snapshot `#step2Form`, then fill each visible required input under `#cellGroups` (use realistic values: 疾病「脓毒症」, 数据集 base row any short text). After each fill, `#fillCount` advances (「已填 n / m」) and `#genHint` lists the remaining missing labels. AI-draft cells (英文/伴随格) and optional exposure dropdowns may stay empty. Keep filling until `#genHint` shows the ready message and `#genBtn` is no longer disabled.
- **Name and generate.** Fill `#docFilename` with `verify-方案台-设计表单` and click `#genBtn`. Success state: `#genNote` reads「已生成 4+单细胞标靶通讯（N 字节），已触发下载（verify-方案台-设计表单.docx），编辑器加载中…」; `#editorStatus` becomes「方案已生成并打开——工具栏即可编辑（所见即所得），「保存」即回传落盘。」; `#dlLink` becomes visible with href `/output/<server-filename>`; `#editorWordCount` grows above 0 字.
- **Side effect.** Read `#genNote` text via `evaluate_in_page`, extract the server filename, and check the file on disk: `ls -la D:/sqtl/.verify-data/output/` — a docx whose byte size matches the N in `#genNote` must exist. This disk check is the mutation proof.
- **Proof.** Capture before/after with `helpers/neo-capture.mjs <pageId> <dir>/design-form` (one pair at the filled-form state, one after generation), and write `design-form-state.json` with `#tplCount`, `#fillCount`, `#genNote`, `#editorStatus`, `#dlLink` href, the disk path + byte size, and `externalModelCalls: 0`.

## Gotchas

- `#genBtn` stays disabled while any required cell is empty; the missing list in `#genHint` (labels like「数据集（整行拼装）」) tells you which. Do not force-click a disabled button — fill the named cells.
- The dataset row is a required cell: the base input (`input[data-role="base"]`) must be non-empty for generation to unlock.
- Strict admission may hide the template you want; if the name search hits nothing, clear `#fName` and pick from the visible cards instead of weakening the journey.
- File name characters are sanitized (`sanitizeFilename`) before download naming — assert the generated note text, not the exact requested string, if you use punctuation.
- The generated preview replaces the template preview; `#editorSaveBtn` only appears in generated mode. In template mode, save is intentionally ignored (canSavePreview red line) — that is a valid assertion, not a bug.
- Triggered downloads go through the browser's download flow; do not judge generation by the download alone — the server-side file under `.verify-data/output/` is the authoritative artifact.
