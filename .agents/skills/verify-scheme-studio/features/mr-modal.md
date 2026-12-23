# 7+ MR catalogue and GTEx selection

The 7+ transcriptome MR form keeps two MR outcomes, GTEx tissues and the GEO transcriptome dataset separate from selection through the downloaded Word document.

## Sub-features

- `mr-two-outcomes` searches EBI, UKB and FinnGen locally. Search, pagination and source changes preserve draft selections; only confirmation changes the form.
- `mr-cancel-reopen` restores confirmed choices on open; cancel, close and Escape discard only the draft.
- `mr-recommend` shows immediate loading and a visible result. One click can issue up to two model requests, for search-term translation and ranking. Offline failure is labelled local rule sorting, not an AI result.
- `gtex-multiselect` offers 48 bilingual tissues, keeps whole blood once and requires another tissue.
- `mr-word` preserves source, exact ID, original phenotype and population in four-part text; non-default sex has a suffix. GEO has its own text slot.

## How to get to it (user POV)

- In 方案设计, search 套路名 for `7+ 转录组MR` and select that card.
- Fill disease and phenotype. Use 选择MR数据集, the GTEx checkbox list and the separate GEO 转录组数据集 row.
- Use 生成方案 and 下载 to inspect the actual Word file.

## Driving it with BrowserOS neo

Preconditions:

- Use a doctor-identified isolated offline instance. The formal integration candidate has an explicitly named one-off port and separate output/database directories; it is not user entry 8143.
- The target must be available under the declared admission configuration; the integration harness explicitly lists all 54 for candidate testing and does not change product admission.

1. Select the 7+ card and open `.mr-open`. Search one ID, select it, flip page and source, then select a different outcome. `.dlg-count` stays at the selected count. The main form remains unchanged until `.mr-confirm` is clicked.
2. Reopen, change a draft pick and cancel. The two confirmed four-part values stay intact. Reopen again to confirm restoration. UKB male/female variants of one ID cannot count as two outcomes.
3. Click AI推荐. Capture the disabled 推荐中 control, loading animation, accessible status and accurate two-request text before the offline stub resolves. Capture the honest fallback or AI-shortlist result. No automatic selection or confirmation occurs.
4. Select two extra GTEx tissues. Whole blood stays once. Enter a clearly synthetic GEO value. Capture the filled form and generate a DOCX; download it with BrowserOS and compare its bytes and paragraph text to the form and visible preview.
5. At 390px, record both the main-page scroll width and MR-panel rectangle. Compare the original UI bytes in the same browser. Record the existing main-layout overflow; the MR panel must remain within the viewport.

## Gotchas

- Other five MR templates and the GTEx 10+ 38/48 rule are not migrated.
- Unresolved `[id]` and `[pmid]` contexts remain HOLD. Local catalogue membership is not scientific suitability.
- FinnGen/UKB European population is an owner-set default, not a source column. Missing source metadata remains 未提供.
- The initial whole-blood-only selection does not satisfy the GTEx requirement.
- A delayed screenshot can show the terminal result rather than pending state. Inspect the actual image; capture click and screenshot in one BrowserOS flow if necessary.
