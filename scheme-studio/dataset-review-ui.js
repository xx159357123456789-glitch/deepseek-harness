import { surveyConstraints } from './survey-constraints.mjs';

const CUSTOM_OPTION = '__user_custom__';
const ADOPTED_PREFIX = '__user_adopted__';

export function withAdoptedOptions(review, adoptedSchemes = []) {
  const samples = new Set((review.samples || []).map(sample => sample.gsm));
  const options = (review.groupOptions || []).filter(option => option.id !== CUSTOM_OPTION && !String(option.id || '').startsWith(ADOPTED_PREFIX));
  const adoptedStatus = adoptedSchemes.map(item => {
    const seen = new Set();
    const reusable = Boolean(item && (!item.gse || item.gse === review.gse) && item.generationId && Array.isArray(item.groups) && item.groups.length && item.groups.every(group => typeof group.label === 'string' && group.label.trim() && Array.isArray(group.sampleIds) && group.sampleIds.length && group.sampleIds.every(id => { if (typeof id !== 'string' || !samples.has(id) || seen.has(id)) return false; seen.add(id); return true; })));
    const id = ADOPTED_PREFIX + JSON.stringify([item?.generationId, item?.targetKey, item?.optionId]);
    if (reusable && !options.some(option => option.id === id)) options.push({ id, label: '用户此前采用', groups: item.groups, source: '用户此前采用', evidence: [], publicationSupported: false, recommended: false });
    return { ...item, reusable, ...(reusable ? { optionIdForReview: id } : { reason: '历史成员不在当前样本列表或分组无效，不能复用' }) };
  });
  if (samples.size) options.push({ id: CUSTOM_OPTION, label: '自行建立分组', groups: [], source: '用户自建', evidence: [], publicationSupported: false, recommended: false });
  return { ...review, groupOptions: options, adoptedStatus };
}

export function createDatasetReviewController(starter, ttlMs = 15 * 60 * 1000) {
  const cache = new Map();
  const inflight = new Map();
  const generations = new Map();
  return {
    open(gse, needText) {
      const key = JSON.stringify([gse, needText]);
      const hit = cache.get(key);
      if (hit && Date.now() - hit.time < ttlMs) return Promise.resolve(hit.data);
      if (inflight.has(key)) return inflight.get(key);
      const generation = generations.get(gse) || 0;
      const request = Promise.resolve().then(() => starter(gse, needText)).then(data => {
        if ((generations.get(gse) || 0) === generation && data.review?.status !== 'failed') cache.set(key, { data, time: Date.now() });
        return data;
      }).finally(() => { if (inflight.get(key) === request) inflight.delete(key); });
      inflight.set(key, request);
      return request;
    },
    recordAdoption(selection) {
      generations.set(selection.gse, (generations.get(selection.gse) || 0) + 1);
      for (const key of cache.keys()) if (JSON.parse(key)[0] === selection.gse) cache.delete(key);
      for (const key of inflight.keys()) if (JSON.parse(key)[0] === selection.gse) inflight.delete(key);
    },
  };
}

export function needsRiskAcknowledgement(review, needText = review?.requestNeedText || '') {
  const metadata = review?.metadata || {};
  const constraints = surveyConstraints({}, needText);
  return review?.status !== 'verified' || Boolean(review?.risks?.length) || (constraints.hasClinical && metadata.hasClinical !== true) || (constraints.hasPrognosis && metadata.hasPrognosis !== true);
}

export function buildDatasetSelection({ review, reviewId, targetKey, optionId, groups, riskAcknowledged }) {
  const option = review?.groupOptions?.find(item => item.id === optionId);
  if (!option || !reviewId || !targetKey || !Array.isArray(groups) || !groups.length) throw new Error('请选择有效分组');
  if (needsRiskAcknowledgement(review) && riskAcknowledged !== true) throw new Error('请确认已知晓核验状态和风险');
  const allowed = new Set((review.samples || []).map(sample => sample.gsm));
  const seen = new Set();
  const normalized = groups.map(group => {
    const label = String(group.label || '').trim();
    if (!label || !Array.isArray(group.sampleIds) || !group.sampleIds.length) throw new Error('组名和成员不能为空');
    const sampleIds = group.sampleIds.map(id => String(id).trim().toUpperCase());
    for (const id of sampleIds) {
      if (!allowed.has(id) || seen.has(id)) throw new Error(`样本无效或重复：${id}`);
      seen.add(id);
    }
    return { label, sampleIds };
  });
  return { gse: review.gse, targetKey, reviewId, optionId, groups: normalized, userEdited: JSON.stringify(normalized) !== JSON.stringify(option.groups), riskAcknowledged: riskAcknowledged === true };
}

export function formatReviewedDataset(review, selection) {
  const m = review.metadata || {};
  const text = value => Array.isArray(value) ? value.filter(item => typeof item === 'string').join('、') : typeof value === 'string' ? value.trim() : '';
  const rawSpecies = text(m.species);
  const species = /^homo sapiens$/i.test(rawSpecies) ? '人' : /^mus musculus$/i.test(rawSpecies) ? '小鼠' : rawSpecies;
  const rawType = text(m.seqType);
  const rawTech = text(m.seqTech);
  const seqType = /^(?:array|microarray|expression profiling by array)$/i.test(rawType) ? '转录组' : /^(?:single[-\s]?cell|scrna[-\s]?seq)$/i.test(rawType) ? '单细胞转录组' : rawType;
  const seqTech = /^(?:array|microarray|expression profiling by array)$/i.test(rawTech || rawType) ? '芯片' : rawTech;
  const groups = selection.groups.map(group => `${group.label} ${group.sampleIds.length}条GSM样本记录`).join(' vs ');
  const tissue = text(m.tissue);
  const compactTissue = [...new Set(tissue.split(/[;；、]/).map(value => value.trim()).filter(Boolean))];
  const tissueText = m.tissueSource === 'sourceName' ? `组织未确认${compactTissue.length && compactTissue.length <= 3 ? `（样本来源：${compactTissue.join('、')}）` : ''}` : compactTissue.length > 3 ? `${compactTissue.slice(0, 3).join('、')}等（详见复核）` : compactTissue.join('、');
  const details = [species, tissueText, groups, [seqType, seqTech].filter((value, index, all) => value && all.indexOf(value) === index).join(' / ')].filter(Boolean);
  return `${selection.gse}${details.length ? `（${details.join('，')}）` : ''}`;
}

export function promptDatasetReview({ review, reviewId, targetKey, adoptedSchemes = [], progress = '', needText = '', signal }) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'dataset-review-overlay';
    const box = document.createElement('section');
    box.className = 'dataset-review-box';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '数据集在线复核');
    const addText = (parent, tag, text) => { const node = document.createElement(tag); node.textContent = text; parent.appendChild(node); return node; };
    const addSourceLink = (parent, url) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !['www.ncbi.nlm.nih.gov', 'eutils.ncbi.nlm.nih.gov', 'pubmed.ncbi.nlm.nih.gov'].includes(parsed.hostname)) return;
        const link = document.createElement('a'); link.href = parsed.href; link.textContent = parsed.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; parent.appendChild(link);
      } catch { return; }
    };
    addText(box, 'h2', `数据集在线复核 ${progress} · ${review.gse}`);
    const metadata = review.metadata || {};
    addText(box, 'p', `状态：${review.status}。${review.status === 'verified' ? '已在线核验' : '未完全核验，请审慎确认'}。`);
    addText(box, 'p', `标题：${metadata.title || '未确认'}；物种：${metadata.species || '未确认'}；${metadata.tissueSource === 'sourceName' ? '组织未确认，样本来源' : '组织'}：${metadata.tissue || '未确认'}；测序：${metadata.seqType || '未确认'} ${metadata.seqTech || ''}`);
    for (const item of (metadata.tissueEvidence || []).slice(0, 20)) addText(box, 'p', `组织证据：${item.gsm || ''} ${item.field || ''} ${item.value || ''}`);
    const flag = value => value === true ? '已确认有' : value === false ? '已确认没有' : '在线未确认';
    addText(box, 'p', `临床信息：${flag(metadata.hasClinical)}；预后信息：${flag(metadata.hasPrognosis)}。`);
    for (const [label, evidence] of [['临床', metadata.clinicalEvidence], ['预后', metadata.prognosisEvidence]]) for (const item of (evidence || []).slice(0, 20)) addText(box, 'p', `${label}证据：${item.gsm || ''} ${item.field || ''} ${item.value || ''}`);
    const constraints = surveyConstraints({}, needText);
    const unmet = (constraints.hasClinical && metadata.hasClinical !== true) || (constraints.hasPrognosis && metadata.hasPrognosis !== true);
    if (unmet) addText(box, 'p', '警示：临床或预后需求与在线证据不符或尚未确认。可知情后自行采用。');
    addText(box, 'h3', '文献与原文证据');
    for (const paper of review.papers || []) {
      const kind = { original: '原始文献', reuse: '复用文献', mention: '仅提及', unconfirmed: '未确认' }[paper.kind] || '未确认';
      const row = addText(box, 'p', `${paper.pmid || ''} ${paper.title || ''} · ${kind} · ${paper.confirmedUsage ? '已确认使用' : '仅提及或未确认使用'} · ${paper.evidenceText || '无可核对引文'} `);
      addSourceLink(row, paper.url);
    }
    if (!(review.papers || []).length) addText(box, 'p', '未找到可核对的文献使用证据');
    for (const source of review.sources || []) {
      const row = addText(box, 'p', `来源：${source.excerpt || source.quote || ''} `); addSourceLink(row, source.url);
    }
    for (const adopted of review.adoptedStatus || []) addText(box, 'p', `用户此前采用（非文献证实）${adopted.reusable ? '，可在下方选择' : `，不可复用：${adopted.reason}`}：${(adopted.groups || []).map(g => `${g.label} ${(g.sampleIds || []).join('、')}`).join('；')}`);
    const samplesDetails = document.createElement('details');
    addText(samplesDetails, 'summary', `展开样本原始资料（${(review.samples || []).length}条）`);
    samplesDetails.addEventListener('toggle', () => {
      if (!samplesDetails.open || samplesDetails.dataset.loaded) return;
      samplesDetails.dataset.loaded = '1';
      for (const sample of review.samples || []) addText(samplesDetails, 'p', `${sample.gsm || ''} · 标题：${sample.title || '未提供'} · 来源：${sample.sourceName || '未提供'} · 特征：${Array.isArray(sample.characteristics) ? sample.characteristics.join('；') : JSON.stringify(sample.attributes || {})}`);
    });
    box.appendChild(samplesDetails);
    addText(box, 'h3', '质量风险和限制');
    for (const risk of review.risks || []) addText(box, 'p', `${risk.level || '风险'}：${risk.message || ''} ${(risk.sampleIds || []).join('、')} ${risk.evidence || ''}`);
    for (const limitation of review.limitations || []) addText(box, 'p', String(limitation));
    addText(box, 'h3', '选择并编辑分组');
    const select = document.createElement('select');
    const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = '请选择一套分组'; select.appendChild(placeholder);
    for (const option of review.groupOptions || []) {
      const node = document.createElement('option'); node.value = option.id;
      node.textContent = `${option.label || option.id}${option.id === review.recommendedOptionId ? '（推荐：组名和数量有文献依据，逐样本未核全）' : ''}${option.publicationSupported ? '（文献支持）' : '（文献未确认）'} · ${option.source || '来源未确认'}`;
      select.appendChild(node);
    }
    box.appendChild(select);
    const rationale = addText(box, 'p', '');
    const groupsBox = document.createElement('div'); box.appendChild(groupsBox);
    let fields = [];
    const addGroup = (group = {}) => {
      const row = document.createElement('div');
      const label = document.createElement('input'); label.value = group.label || ''; label.setAttribute('aria-label', '组名');
      const ids = document.createElement('textarea'); ids.value = (group.sampleIds || []).join('\n'); ids.setAttribute('aria-label', 'GSM 样本编号');
      const count = addText(row, 'p', '');
      const update = () => { count.textContent = `样本数：${ids.value.split(/[\s,，、;；]+/).filter(Boolean).length}`; };
      ids.addEventListener('input', update); update(); row.append(label, ids);
      const remove = addText(row, 'button', '排除此组'); remove.type = 'button';
      const field = { label, ids }; remove.addEventListener('click', () => { fields = fields.filter(item => item !== field); row.remove(); });
      groupsBox.appendChild(row); fields.push(field);
    };
    const render = () => {
      groupsBox.replaceChildren(); fields = [];
      const option = (review.groupOptions || []).find(item => item.id === select.value);
      rationale.textContent = [option?.recommendationReason || option?.reason || (option?.recommended ? '推荐依据请参照上述可核对文献证据' : '无已确认的推荐依据'), ...(option?.evidence || []).map(e => `${e.pmid || ''} ${e.quote || ''} ${e.url || ''}`)].join('\n');
      for (const group of option?.groups || []) addGroup(group);
      if (option?.id === CUSTOM_OPTION) addGroup();
    };
    select.addEventListener('change', render); render();
    const add = addText(box, 'button', '新增分组'); add.type = 'button';
    add.addEventListener('click', () => { if (select.value) addGroup(); });
    const acknowledgement = document.createElement('input'); acknowledgement.type = 'checkbox';
    const ackLabel = document.createElement('label'); ackLabel.append(acknowledgement, document.createTextNode('我已知晓核验状态和上述风险，仍选择继续')); box.appendChild(ackLabel);
    const error = addText(box, 'p', ''); error.setAttribute('role', 'alert');
    const cancel = addText(box, 'button', '取消'); cancel.type = 'button';
    const confirm = addText(box, 'button', '确认此分组'); confirm.type = 'button';
    const finish = value => { signal?.removeEventListener('abort', onAbort); overlay.remove(); resolve(value); };
    const onAbort = () => finish(null);
    cancel.addEventListener('click', () => finish(null));
    confirm.addEventListener('click', () => {
      try {
        if (unmet && !acknowledgement.checked) throw new Error('请确认已知晓需求与在线证据不符或未确认');
        const groups = fields.map(field => ({ label: field.label.value, sampleIds: field.ids.value.split(/[\s,，、;；]+/).filter(Boolean) }));
        const selection = buildDatasetSelection({ review, reviewId, targetKey, optionId: select.value, groups, riskAcknowledged: acknowledgement.checked });
        finish({ selection, text: formatReviewedDataset(review, selection) });
      } catch (err) { error.textContent = err.message; }
    });
    if (signal?.aborted) { finish(null); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    overlay.appendChild(box); document.body.appendChild(overlay);
  });
}
