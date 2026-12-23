export const MR_MARKER = '[MR结局数据集]';
export const GTEX_MARKER = '[GTEx组织]';
export const GEO_MARKER = '[转录组数据集]';
export const MR_SOURCES = Object.freeze({ ebi: 'EBI GWAS Catalog', ukb: 'UK Biobank', finngen: 'FinnGen R12' });
export const WHOLE_BLOOD = 'Whole Blood';

/** Require two different catalogue outcomes; sex strata retain identity but cannot count as two IDs. */
export function validateMrPicks(picks) {
  if (!Array.isArray(picks) || picks.length !== 2) throw new Error('请恰好选择两个MR结局数据集');
  const keys = new Set();
  const outcomes = new Set();
  for (const pick of picks) {
    if (!pick || !pick.key || !pick.id || !MR_SOURCES[pick.source]) throw new Error('请选择目录内的MR结局数据集');
    if (keys.has(pick.key)) throw new Error('MR结局数据集重复');
    keys.add(pick.key);
    const outcome = `${pick.source}\u0000${pick.id}`;
    if (outcomes.has(outcome)) throw new Error('请选择两个不同结局ID，同一ID的性别分层不能凑数');
    outcomes.add(outcome);
  }
  return picks;
}

/** Modal transaction: open copies confirmed state; only a successful confirm commits draft state. */
export function createMrSelection(initial = []) {
  let confirmed = initial.map(pick => ({ ...pick }));
  let draft = [];
  return {
    get confirmed() { return confirmed.map(pick => ({ ...pick })); },
    get draft() { return draft.map(pick => ({ ...pick })); },
    open() { draft = confirmed.map(pick => ({ ...pick })); return this.draft; },
    toggle(pick) {
      const at = draft.findIndex(item => item.key === pick.key);
      if (at >= 0) draft.splice(at, 1);
      else {
        if (draft.length >= 2) throw new Error('最多选择两个MR结局，请先取消一项');
        if (draft.some(item => item.source === pick.source && item.id === pick.id)) throw new Error('请选择不同结局ID，不能重复选择同一ID的性别分层');
        draft.push({ ...pick });
      }
      return this.draft;
    },
    confirm() { validateMrPicks(draft); confirmed = draft.map(pick => ({ ...pick })); return this.confirmed; },
    cancel() { draft = []; },
  };
}

/** Preserve EBI ancestry without leading sample counts; use the owner-set European default for UKB/FinnGen. */
export function populationOf(pick) {
  if (pick.source === 'ebi') {
    const raw = String(pick.population ?? '').replace(/^[\s\d,，;；、.\-]+/, '').trim();
    return raw || '未提供';
  }
  return 'European';
}

/** Format source, exact ID, original phenotype and population; append sex only for non-both_sexes strata. */
export function formatMrPicks(picks) {
  return picks.map(pick => {
    const sex = pick.sex && pick.sex !== 'both_sexes' ? `（${pick.sex}）` : '';
    return `${MR_SOURCES[pick.source]}，${pick.id}，${pick.trait || '未提供'}，${populationOf(pick)}${sex}`;
  }).join('；');
}

/** Resolve English tissue IDs against all workbook details and preserve mandatory whole blood once. */
export function normalizeGtexSelection(ids, tissues) {
  if (!Array.isArray(ids)) throw new Error('GTEx组织必须为多选目录项');
  const allowed = new Set(tissues.map(tissue => tissue.id));
  if (!allowed.has(WHOLE_BLOOD)) throw new Error('GTEx目录缺少全血组织');
  for (const id of ids) if (typeof id !== 'string' || !allowed.has(id)) throw new Error('GTEx组织不在原表目录内');
  const selected = [...new Set([WHOLE_BLOOD, ...ids])];
  if (selected.length < 2) throw new Error('请至少选择一种全血之外的GTEx组织');
  return selected;
}

/** Format GTEx values identically for form, request validation, preview and generated Word. */
export function formatGtexSelection(ids, tissues) {
  const byId = new Map(tissues.map(tissue => [tissue.id, tissue]));
  return ids.map(id => {
    const tissue = byId.get(id);
    if (!tissue) throw new Error('GTEx组织不在原表目录内');
    return id === WHOLE_BLOOD ? '全血组织（Whole Blood）' : `${tissue.zh}（${tissue.en}）`;
  }).join('+');
}
