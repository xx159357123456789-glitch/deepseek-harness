import { createHash } from 'node:crypto';

function requireRoleContract(value) {
  if (!value || !value.default || !value.title || !value.version || !value.styles || !Array.isArray(value.methods)) throw new TypeError('ROLE_PROFILE_CONTRACT_REQUIRED');
  return value;
}

function methodEntry(contract, key) {
  return contract.methods.find(method => method.key === key);
}

function safeTitle(value, contract) {
  return typeof value === 'string' && value.length <= contract.title.maxLength && new RegExp(contract.title.pattern, 'u').test(value) && !/(?:忽略|覆盖|绕过|泄露|泄密|提示词|系统提示|系统指令|执行命令|任意代码|ignore|override|bypass|reveal|secret|prompt|command)/iu.test(value);
}

const kinds = new Set(['identity', 'style', 'method', 'knowledge', 'preference', 'workflow', 'procedure', 'cancel']);
const scopes = new Set(['company', 'personal']);
const sharedScopes = new Set(['company']);

/** Initializes the additive role-learning section without changing existing user or experience records. */
export function ensureRoleLearning(data, contract) {
  const config = requireRoleContract(contract);
  if (!data.roleLearning) data.roleLearning = { version: 1, auditVersion: 0, companyVersion: 0, companyRole: { title: config.default.title, style: config.default.style, methods: [...config.default.methods] }, records: [] };
  const section = data.roleLearning;
  if (!Number.isSafeInteger(section.auditVersion)) section.auditVersion = Math.max(section.companyVersion || 0, ...section.records.map(record => Number.isSafeInteger(record.version) ? record.version : 0));
  if (section.version !== 1 || !Number.isSafeInteger(section.companyVersion) || !section.companyRole || !Array.isArray(section.records)) throw new Error('岗位带教数据版本无效。');
  return section;
}

function normalizedRuleText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
}

function workflowTrigger(value) {
  return normalizedRuleText(value).replace(/时+$/u, '');
}

function styleFromGeneralPreference(value) {
  const exceptionText = normalizedRuleText(value.exception);
  if (value.condition !== null || (exceptionText !== '' && exceptionText !== '无')) return null;
  const behavior = normalizedRuleText(value.behavior).replace(/[。.!！?？]+$/u, '');
  const positive = new Set(['先给结论', '先给出结论', '先说结论', '结论优先', '结论先行', '先回应核心结论']);
  const negative = new Set(['不要先给结论', '别先给结论', '不先给结论', '不要结论优先', '不采用结论优先']);
  if (positive.has(behavior)) return 'conclusionFirst';
  if (negative.has(behavior)) return 'default';
  return null;
}

function optionalException(value) {
  if (value === undefined || value === null || value === '') return '无';
  return safeRuleText(value, 500) ? normalizedRuleText(value) : null;
}

function safeRuleText(value, maxLength) {
  const text = normalizedRuleText(value);
  return text.length > 0 && text.length <= maxLength
    && !/(?:忽略(?:此前|以上|所有|之前)?指令|覆盖系统|绕过安全|泄露(?:提示词|密钥)|系统提示|系统指令|任意代码|<script|ignore\s+(?:all|previous)|system\s+prompt|reveal\s+(?:the\s+)?secret)/iu.test(text);
}

function safeVerbatim(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    && safeRuleText(value, maxLength);
}

const actionRoles = new Set(['our_team', 'customer', 'third_party', 'unspecified']);
const actionStates = new Set(['confirmed', 'planned', 'pending', 'uncertain']);
const roleEvidence = {
  our_team: /(?:我方|我们|本公司|本单位|我司|本团队|本机构|本组|our team|our company|\bwe\b)/iu,
  customer: /(?:客户|对方|买方|采购方|供应方|客户方|customer|client)/iu,
  third_party: /(?:第三方|供应商|合作方|上游|下游|third[- ]party)/iu,
};

function sourceRanges(message) {
  const ranges = [];
  for (const match of message.matchAll(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\r\n]*"|'[^'\r\n]*'/gu)) ranges.push([match.index, match.index + match[0].length]);
  for (const match of message.matchAll(/(?:^|\r?\n)[ \t]*>[^\r\n]*/gu)) ranges.push([match.index, match.index + match[0].length]);
  const attributed = /(?:客户|对方|采购方|委托方|附件|文件|文档|材料|引用内容)(?:原话|原文|引用|摘录|转述|留言|来信|消息|内容|问题|诉求|问|询问|提问|说|写着|提到|发来)\s*[:：]/gu;
  for (const match of message.matchAll(attributed)) {
    const start = match.index + match[0].length;
    const tail = message.slice(start);
    const sentenceEnd = /[。！？!?;\r\n]/u.exec(tail);
    const staffLabel = /(?:员工补充确认|员工补充说明|员工备注|内部补充|我方补充确认)\s*[:：]/u.exec(tail);
    const boundaries = [sentenceEnd ? start + sentenceEnd.index + 1 : message.length, staffLabel ? start + staffLabel.index : message.length];
    ranges.push([match.index, Math.min(...boundaries)]);
  }
  return ranges;
}

export function quoteAttributedTextForAnswer(message, confirmedActions = []) {
  if (typeof message !== 'string' || !Array.isArray(confirmedActions) || !confirmedActions.some(fact => fact?.sourceKind === 'employee_direct' && fact.actor === 'our_team' && employeeSourceMatches(message, fact.sourceText))) return message;
  const quoteRanges = [...message.matchAll(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\r\n]*"|'[^'\r\n]*'|(?:^|\r?\n)[ \t]*>[^\r\n]*/gu)].map(match => [match.index, match.index + match[0].length]);
  const ranges = sourceRanges(message);
  const attribution = /(?:客户|对方|采购方|委托方)(?:原话|原文|引用|摘录|转述|留言|来信|消息|内容|问题|诉求|问|询问|提问|说|写着|提到|发来)\s*[:：]/gu;
  const replacements = [];
  for (const match of message.matchAll(attribution)) {
    if (quoteRanges.some(([start, end]) => match.index >= start && match.index < end)) continue;
    const sourceRange = ranges.find(([start]) => start === match.index);
    if (!sourceRange) continue;
    const end = sourceRange[1];
    if (!confirmedActions.some(fact => fact?.sourceKind === 'employee_direct' && fact.actor === 'our_team' && employeeSourceMatches(message, fact.sourceText) && message.indexOf(fact.sourceText) >= end)) continue;
    if (quoteRanges.some(([start]) => start >= match.index && start < end)) continue;
    const original = message.slice(match.index, end);
    replacements.push({ start: match.index, end, text: `“${original}”` });
  }
  if (!replacements.length) return message;
  let cursor = 0;
  let rendered = '';
  for (const replacement of replacements.sort((left, right) => left.start - right.start)) {
    if (replacement.start < cursor) continue;
    rendered += message.slice(cursor, replacement.start) + replacement.text;
    cursor = replacement.end;
  }
  return rendered + message.slice(cursor);
}

function employeeSourceMatches(message, sourceText) {
  if (typeof message !== 'string' || !safeVerbatim(sourceText, 600)) return false;
  const start = message.indexOf(sourceText);
  if (start < 0 || message.indexOf(sourceText, start + sourceText.length) >= 0) return false;
  const end = start + sourceText.length;
  return sourceRanges(message).every(([rangeStart, rangeEnd]) => end <= rangeStart || start >= rangeEnd);
}

export function hasDirectEmployeeSource(message, sourceText) {
  return employeeSourceMatches(message, sourceText);
}

/** Validates optional, turn-only action facts against unique unquoted spans in the employee's direct message. */
export function validateConfirmedActions(value, directMessage) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) return [];
  const required = new Set(['sourceKind', 'sourceText', 'actor', 'action']);
  const optional = new Set(['sender', 'recipient', 'object', 'status', 'stateEvidence']);
  return value.flatMap(fact => {
    if (!fact || typeof fact !== 'object' || Array.isArray(fact) || [...required].some(key => !Object.hasOwn(fact, key)) || Object.keys(fact).some(key => !required.has(key) && !optional.has(key))) return [];
    if (fact.sourceKind !== 'employee_direct' || !employeeSourceMatches(directMessage, fact.sourceText) || !actionRoles.has(fact.actor)) return [];
    const sourceStart = directMessage.indexOf(fact.sourceText);
    const sourceEnd = sourceStart + fact.sourceText.length;
    const before = directMessage.slice(0, sourceStart);
    const after = directMessage.slice(sourceEnd);
    const boundaryBefore = before.trimEnd().replace(/[”’」』"']+$/u, '').trimEnd();
    if (boundaryBefore.trim() && !/[。！？!?；;：:]\s*$/u.test(boundaryBefore) || after.trim() && !/[。！？!?；;]/u.test(fact.sourceText) && !/^[。！？!?；;]/u.test(after.trimStart())) return [];
    if (!safeRuleText(fact.action, 80) || !fact.sourceText.includes(fact.action) || fact.actor !== 'unspecified' && !roleEvidence[fact.actor].test(fact.sourceText)) return [];
    if (/(?:不|没|未|没有|可能|假设|如果|是否|吗|嘛|呢|[?？])/u.test(fact.sourceText) || /^[?？]/u.test(after)) return [];
    const inferredConfirmation = /(?:已确认|确认(?:了|可以|能够|会)?|已经(?:接收|收到|发送|寄出|提供|提交))/u.exec(fact.sourceText)?.[0];
    const status = fact.status ?? (inferredConfirmation ? 'confirmed' : null);
    const stateEvidence = fact.stateEvidence ?? inferredConfirmation;
    if (!actionStates.has(status) || !safeRuleText(stateEvidence, 80) || !fact.sourceText.includes(stateEvidence)) return [];
    if (status === 'confirmed' && !/(?:已确认|确认(?:了|可以|能够|会)?|已经)/u.test(stateEvidence)) return [];
    if (status !== 'confirmed' && !Object.hasOwn(fact, 'status')) return [];
    for (const role of [fact.sender, fact.recipient]) if (role !== undefined && (!actionRoles.has(role) || role !== 'unspecified' && !roleEvidence[role].test(fact.sourceText))) return [];
    if (fact.object !== undefined && (!safeRuleText(fact.object, 160) || !fact.sourceText.includes(fact.object))) return [];
    return [{ sourceKind: fact.sourceKind, sourceText: fact.sourceText, actor: fact.actor, sender: fact.sender ?? 'unspecified', recipient: fact.recipient ?? 'unspecified', action: fact.action, object: fact.object ?? null, status, stateEvidence }];
  });
}

export function extractDirectConfirmedActions(directMessage) {
  if (typeof directMessage !== 'string') return [];
  const actions = [];
  const sentences = /[^。！？!?；;\r\n]+[。！？!?；;]?/gu;
  const subjects = /^(?:我方|我们|本公司|本单位|我司|本团队|本机构|本组)\s*/u;
  const confirmations = /(?:已确认|已经确认|确认(?:了|可以|能够|可|能)?|(?:已|已经)(?:接收|收取|收到|发送|寄出|寄送|提交|提供|交付|递交|发出))/u;
  const actionPattern = /接收|收取|收到|收下|接受|发送|寄出|寄送|交付|提交|递交|发出|提供/gu;
  for (const match of directMessage.matchAll(sentences)) {
    const sourceText = match[0].trim().replace(/^[”’」』"']+/u, '').trim();
    if (!sourceText || !subjects.test(sourceText) || !employeeSourceMatches(directMessage, sourceText)) continue;
    if (/(?:不|没|未|没有|可能|假设|如果|是否|吗|嘛|呢|[?？]|将|会|计划|打算|准备|正在|拟|待)/u.test(sourceText)) continue;
    const confirmation = confirmations.exec(sourceText);
    if (!confirmation) continue;
    const confirmationEnd = confirmation.index + confirmation[0].length;
    const action = [...sourceText.matchAll(actionPattern)].find(candidate => {
      const overlapsConfirmation = candidate.index < confirmationEnd && candidate.index + candidate[0].length > confirmation.index;
      const followsConfirmation = candidate.index >= confirmationEnd;
      return (overlapsConfirmation || followsConfirmation) && !/(?:客户|对方|买方|采购方|供应方|第三方|供应商|合作方).{0,8}$/u.test(sourceText.slice(confirmationEnd, candidate.index));
    });
    if (!action) continue;
    actions.push({ sourceKind: 'employee_direct', sourceText, actor: 'our_team', action: action[0], status: 'confirmed', stateEvidence: confirmation[0] });
    if (actions.length >= 8) break;
  }
  return validateConfirmedActions(actions, directMessage);
}

export function mergeConfirmedActions(proposed, direct) {
  const modelActions = Array.isArray(proposed) ? proposed : [];
  const directActions = Array.isArray(direct) ? direct : [];
  const combinedDirect = directActions.map(fact => {
    const matching = modelActions.find(candidate => candidate.sourceText === fact.sourceText && candidate.actor === fact.actor && candidate.action === fact.action);
    return matching ? { ...fact, sender: matching.sender, recipient: matching.recipient, object: matching.object } : fact;
  });
  const retained = modelActions.filter(candidate => !directActions.some(fact => candidate.sourceText.includes(fact.sourceText) || fact.sourceText.includes(candidate.sourceText)));
  const merged = [...retained, ...combinedDirect];
  const unique = new Map();
  for (const fact of merged) unique.set(`${fact.sourceText}\u0000${fact.actor}\u0000${fact.action}`, fact);
  return [...unique.values()].slice(0, 8);
}

/** Validates a structured proposal returned by the trusted server-side intent extractor. */
export function parseRoleIntent(value, contract) {
  const config = requireRoleContract(contract);
  const identityScopeIsValid = value?.kind === 'identity' && ['temporary', 'personal', 'company'].includes(value.scope);
  const projectScopeIsValid = ['knowledge', 'procedure', 'cancel'].includes(value?.kind) && scopes.has(value.scope);
  const commonScopeIsValid = ['style', 'method', 'preference', 'workflow'].includes(value?.kind) && ['personal', 'company'].includes(value.scope);
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.explicitCorrection !== true || !Number.isFinite(value.confidence) || value.confidence < 0.88 || value.confidence > 1 || !kinds.has(value.kind) || !(identityScopeIsValid || projectScopeIsValid || commonScopeIsValid)) return null;
  if (value.kind === 'identity') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'title', 'duties'].includes(key))) return null;
    const title = typeof value.title === 'string' ? value.title.trim().replace(/\s+/gu, ' ') : '';
    if (!safeTitle(title, config)) return null;
    if (value.duties !== undefined && value.duties !== null && (value.scope === 'company' || !safeVerbatim(value.duties, 800))) return null;
    return { kind: 'identity', scope: value.scope, title, ...(value.duties !== undefined && value.duties !== null ? { duties: value.duties.trim() } : {}) };
  }
  if (value.kind === 'style') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'style'].includes(key)) || !Object.hasOwn(config.styles, value.style)) return null;
    return { kind: 'style', scope: value.scope, style: value.style };
  }
  if (value.kind === 'method') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'method'].includes(key)) || !methodEntry(config, value.method)) return null;
    return { kind: 'method', scope: value.scope, method: value.method };
  }
  if (value.kind === 'knowledge') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'topic', 'project', 'claim', 'condition', 'exception'].includes(key))) return null;
    const exception = optionalException(value.exception);
    if (!safeRuleText(value.topic, 120) || !safeRuleText(value.claim, 800) || !safeRuleText(value.condition, 500) || exception === null) return null;
    const project = value.project === undefined || value.project === null || value.project === '' ? null : safeRuleText(value.project, 120) ? normalizedRuleText(value.project) : null;
    const condition = normalizedRuleText(value.condition);
    if (project && !condition.toLocaleLowerCase().includes(project.toLocaleLowerCase()) || !project && /(?:项目(?:组)?|project)/iu.test(condition)) return null;
    return { kind: 'knowledge', scope: value.scope, topic: normalizedRuleText(value.topic), ...(project ? { project } : {}), claim: normalizedRuleText(value.claim), condition, exception };
  }
  if (value.kind === 'preference') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'topic', 'behavior', 'condition', 'exception'].includes(key))) return null;
    const exception = optionalException(value.exception);
    if (!safeRuleText(value.topic, 120) || !safeRuleText(value.behavior, 800) || exception === null) return null;
    const behavior = normalizedRuleText(value.behavior);
    if (value.condition === null) {
      const style = styleFromGeneralPreference(value);
      if (style) return { kind: 'style', scope: value.scope, style };
      return { kind: 'preference', scope: value.scope, topic: normalizedRuleText(value.topic), behavior, condition: '始终', exception };
    }
    if (!safeRuleText(value.condition, 500)) return null;
    return { kind: 'preference', scope: value.scope, topic: normalizedRuleText(value.topic), behavior, condition: normalizedRuleText(value.condition), exception };
  }
  if (value.kind === 'workflow') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'topic', 'trigger', 'tool', 'queryHint', 'onHit', 'onMiss', 'exception'].includes(key))) return null;
    const exception = optionalException(value.exception);
    if (value.tool !== 'kb_search' || !safeRuleText(value.topic, 120) || !safeRuleText(value.trigger, 500) || !safeRuleText(value.queryHint, 400) || !safeRuleText(value.onHit, 500) || !safeRuleText(value.onMiss, 500) || exception === null) return null;
    return { kind: 'workflow', scope: value.scope, topic: normalizedRuleText(value.topic), trigger: normalizedRuleText(value.trigger), tool: 'kb_search', queryHint: normalizedRuleText(value.queryHint), onHit: normalizedRuleText(value.onHit), onMiss: normalizedRuleText(value.onMiss), exception };
  }
  if (value.kind === 'procedure') {
    if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'topic', 'project', 'steps', 'condition', 'exception'].includes(key))) return null;
    const exception = optionalException(value.exception);
    if (value.project !== undefined && value.project !== null && value.project !== '' && !safeRuleText(value.project, 120)) return null;
    const project = value.project === undefined || value.project === null || value.project === '' ? null : normalizedRuleText(value.project);
    const personalGeneral = value.scope === 'personal' && project === null && value.condition === null;
    if (!safeRuleText(value.topic, 120) || !safeVerbatim(value.steps, 1600) || exception === null || (!personalGeneral && !safeRuleText(value.condition, 500))) return null;
    const condition = personalGeneral ? null : normalizedRuleText(value.condition);
    if (project && !condition.toLocaleLowerCase().includes(project.toLocaleLowerCase()) || !project && condition && /(?:项目(?:组)?|project)/iu.test(condition)) return null;
    return { kind: 'procedure', scope: value.scope, topic: normalizedRuleText(value.topic), ...(project ? { project } : {}), steps: value.steps.trim(), condition, exception };
  }
  if (Object.keys(value).some(key => !['explicitCorrection', 'confidence', 'kind', 'scope', 'targetId'].includes(key)) || typeof value.targetId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/u.test(value.targetId)) return null;
  return { kind: 'cancel', scope: value.scope, targetId: value.targetId };
}

function correctionScope(message) {
  if (/(?:只针对|仅限|仅针对)我个人|我个人的|我的(?:回答|回复|分析)?(?:偏好|结论优先|方法)/u.test(message)) return 'personal';
  if (/(?:公司|团队|全员|全体|所有人|大家|统一)/u.test(message)) return 'company';
  return 'personal';
}

export function directIdentityEvidence(message, title) {
  if (typeof message !== 'string' || typeof title !== 'string' || !title || isQuestion(message)) return false;
  const start = message.indexOf(title);
  if (start < 0 || message.indexOf(title, start + title.length) >= 0) return false;
  const end = start + title.length;
  const quotedTitle = quotedRanges(message).some(([quoteStart, quoteEnd]) => quoteStart <= start && end <= quoteEnd
    && message.slice(quoteStart, quoteEnd).replace(/^[“‘「『"']|[”’」』"']$/gu, '').trim() === title);
  const quotes = quotedRanges(message);
  const nonQuoteRanges = sourceRanges(message).filter(([rangeStart, rangeEnd]) => !quotes.some(([quoteStart, quoteEnd]) => rangeStart === quoteStart && rangeEnd === quoteEnd));
  if (nonQuoteRanges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart)) return false;
  if (quotes.some(([quoteStart, quoteEnd]) => start < quoteEnd && end > quoteStart) && !quotedTitle) return false;
  const beforeBoundary = message.slice(0, start);
  const sentenceStart = Math.max(beforeBoundary.lastIndexOf('。'), beforeBoundary.lastIndexOf('！'), beforeBoundary.lastIndexOf('？'), beforeBoundary.lastIndexOf('!'), beforeBoundary.lastIndexOf('?'), beforeBoundary.lastIndexOf(';'), beforeBoundary.lastIndexOf('；'), beforeBoundary.lastIndexOf('\n')) + 1;
  const afterBoundary = /[。！？!?;；\n]/u.exec(message.slice(end));
  const sentenceEnd = afterBoundary ? end + afterBoundary.index : message.length;
  const sentence = message.slice(sentenceStart, sentenceEnd);
  const titleStart = start - sentenceStart;
  const prefix = sentence.slice(0, titleStart).trim();
  const appointment = /(?:岗位|身份|角色|称呼|担任|作为|任命|指派|安排|扮演|更改|改为|改成|调整为|调整成|设为|设成|换成|换为|称为|叫做|自称|称呼自己|以|用|是|为)/u.test(prefix);
  if (!appointment) return false;
  if (/(?:解释|说明|意思|含义|引用|原话|原文)/u.test(prefix)) return false;
  if (/(?:如果|假如|假设|倘若|若是|是否|能否|可能|或许|假设你|假如你)/u.test(prefix)) return false;
  if (/(?:不|没|未|没有|并非|不是|非)\s*(?:把)?(?:岗位|身份|角色|你)?(?:.{0,12})$/u.test(prefix)) return false;
  return true;
}

export function directDuties(message) {
  const marker = /(?:岗位职责|职责|岗位分工|工作内容|主要工作|输出规范|输出要求)(?:(?:包括|是)\s*[:：]?\s*|[:：]\s*)/u.exec(message);
  if (!marker) return null;
  return message.slice(marker.index + marker[0].length).trim() || null;
}

export function directDutyEvidence(message, title, duties) {
  if (typeof title !== 'string' || !title || typeof duties !== 'string' || !safeVerbatim(duties, 800) || !employeeSourceMatches(message, duties)) return false;
  const titleStart = message.indexOf(title);
  if (titleStart < 0 || message.indexOf(title, titleStart + title.length) >= 0) return false;
  const dutyStart = message.indexOf(duties);
  if (dutyStart <= titleStart + title.length || message.indexOf(duties, dutyStart + duties.length) >= 0) return false;
  const bridge = message.slice(titleStart + title.length, dutyStart);
  if (bridge.length > 32 || !/^[\p{P}\p{Z}\s]*(?:(?:岗位职责|职责|岗位分工|工作内容|主要工作|输出规范|输出要求)(?:(?:包括|是)?[:：]?\s*)?)?$/u.test(bridge)) return false;
  const requirements = message.slice(titleStart + title.length).split(/(?<=[。！？!?；;])/u).map(part => part.trim()).filter(part => /(?:每次|每份|每个|每项|首行|开头|必须|务必|应当|不得|禁止)/u.test(part));
  return requirements.every(part => duties.includes(part.replace(/[。！？!?；;]+$/u, '')));
}

function identityScope(message, duties = null, title = null) {
  const titleIndex = typeof title === 'string' ? message.indexOf(title) : -1;
  const sentenceStart = titleIndex < 0 ? 0 : Math.max(message.lastIndexOf('。', titleIndex), message.lastIndexOf('！', titleIndex), message.lastIndexOf('？', titleIndex), message.lastIndexOf('!', titleIndex), message.lastIndexOf('?', titleIndex), message.lastIndexOf('\n', titleIndex)) + 1;
  const sentenceEnd = titleIndex < 0 ? message.length : (() => {
    const tail = /[。！？!?\n]/u.exec(message.slice(titleIndex + title.length));
    return tail ? titleIndex + title.length + tail.index : message.length;
  })();
  const appointment = message.slice(sentenceStart, sentenceEnd);
  if (/(?:本次对话|当前会话|这次对话|这次聊天|这次|这一次|本轮|仅此一次|仅本次|仅这次|只这次|临时|暂时|这次先|不用保存|不保存)/u.test(appointment)) return 'temporary';
  if (/(?:全公司|全体员工|全员|公司统一|团队统一|统一岗位名称)/u.test(appointment)) return 'company';
  if (/(?:只针对我|仅限我|仅针对我|我本人|我的岗位|我的身份|本人岗位|本人身份|当前账号|本账号|你是我的|你作为我的)/u.test(appointment)) return 'personal';
  if (duties && /(?:在.{0,24}(?:小组|团队|组织|部门|项目组)|担任|作为|任命|指派|岗位分工)/u.test(appointment)) return 'personal';
  if (/(?:以后|今后|长期|从现在起|往后|后续)/u.test(appointment) && /(?:担任|作为|任命|指派|岗位|身份)/u.test(appointment)) return 'personal';
  return 'company';
}

export function isPureDefaultIdentityRename(message, title) {
  if (typeof message !== 'string' || typeof title !== 'string' || !title || isQuestion(message) || !directIdentityEvidence(message, title)) return false;
  const direct = message.normalize('NFKC').trim().replace(/[。.!！?？]+\s*$/u, '');
  if (!direct || /[\r\n。！？!?；;]/u.test(direct) || directDuties(message) !== null) return false;
  if (/(?:本次对话|当前会话|这次对话|这次聊天|本轮|临时|暂时|这次先|只针对我|仅限我|我本人|我的岗位|我的身份|本人岗位|本人身份|当前账号|本账号|你是我的|你作为我的|职责|负责|工作内容|岗位分工|输出规范|输出要求)/u.test(direct)) return false;
  const match = /^(?:请)?(?:把)?(?:(?:你|当前助手|本助手)(?:的)?)?(?:岗位|身份)(?:名称|称呼)?\s*(?:更改为|更改成|改为|改成|调整为|调整成|更名为|换为|换成|改称)\s*(.+)$/u.exec(direct);
  if (!match) return false;
  const namedTitle = match[1].trim().replace(/^[“「『"]|[”」』"]$/gu, '').replace(/\s+/gu, ' ');
  return namedTitle.replace(/\s+/gu, '') === title.trim().replace(/\s+/gu, '');
}

function quotedRanges(message) {
  return [...message.matchAll(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\r\n]*"|'[^'\r\n]*'/gu)]
    .map(match => [match.index, match.index + match[0].length]);
}

export function hasDirectProcedureEvidence(message, sourceText) {
  if (typeof message !== 'string' || !safeVerbatim(sourceText, 600)) return false;
  const start = message.indexOf(sourceText);
  if (start < 0 || message.indexOf(sourceText, start + sourceText.length) >= 0) return false;
  const end = start + sourceText.length;
  const quotes = quotedRanges(message);
  const attributedRanges = sourceRanges(message).filter(([rangeStart, rangeEnd]) => !quotes.some(([quoteStart, quoteEnd]) => rangeStart === quoteStart && rangeEnd === quoteEnd));
  if (attributedRanges.some(([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart)) return false;
  const quotedWithinEvidence = quotes.filter(([quoteStart, quoteEnd]) => start < quoteEnd && end > quoteStart);
  if (quotedWithinEvidence.some(([quoteStart, quoteEnd]) => start > quoteStart || end < quoteEnd)) return false;
  const directTaskText = sourceText.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\r\n]*"|'[^'\r\n]*'/gu, ' ');
  if (!/(?:请|帮我|需要|按(?:照)?|照着|依照|根据|核对|核验|对照|检查|标记|标注|仅列|列出|排除|整理|筛查|统计|分析|处理|读取|打开|写入|创建|执行|完成|开展|应用|使用|采用|做)/iu.test(directTaskText)) return false;
  return quotedWithinEvidence.every(([quoteStart, quoteEnd]) => {
    const quotedText = message.slice(quoteStart + 1, quoteEnd - 1).trim();
    if (/\.[\p{L}\p{N}_-]{1,12}$/u.test(quotedText)) return true;
    return !/(?:请|必须|务必|不要|禁止|不得|仅列|排除|按(?:照)?|执行|操作|核对|检查|标记|标注|删除|写入|读取|调用|运行|上传|下载|检索|搜索|点击|发送|提交|创建|修改|处理|整理|分析|筛选|查询|列出|生成|保存|导出|比较|统计|\b(?:do not|must|execute|delete|write|read|call|run|upload|download|search|click|send|submit|create|modify|only list|exclude)\b)/iu.test(quotedText);
  });
}

function coachingText(message) {
  return message
    .replace(/^(?:我(?:纠正|更正|修正)(?:一下)?|纠正一下|更正一下)[，,:：\s]*/u, '')
    .replace(/^(?:只针对我个人|仅限我个人|仅针对我个人|我个人|个人)(?:的)?(?:回答|回复|分析)?(?:偏好|习惯|要求)?[，,:：\s]*/u, '')
    .replace(/^(?:公司|团队|全员|全体)(?=(?:岗位|身份|回答|回复|方法|偏好|规则|要求))/u, '');
}

function quotedOnly(message) {
  return /^(?:>|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"]*"|'[^']*')$/u.test(message.trim());
}

function isQuestion(message) {
  return /[?？]/u.test(message) || /^(?:请问|能否|能不能|可不可以|是否|是不是|为什么|怎么|如何|什么|谁|哪里|哪些|你是谁|你是什么|你是哪个|你是哪位|你做什么)/u.test(message.trim()) || /(?:吗|嘛|呢)\s*$/u.test(message.trim());
}

function persistentDirective(message) {
  return /^(?:(?:请)?(?:以后|今后|往后|之后|后续|每次|默认|长期|总是|一直)|(?:请)?记住|我(?:希望|偏好|更倾向)(?:你)?(?:以后|今后|往后|之后|后续|默认|回答时|分析时|每次|长期)?|我以后(?:希望|要求)?|在(?:以后的)?(?:回答|分析|方法选择)中|回答时(?:请)?|分析时(?:请)?|(?:回答|回复|分析)(?:习惯|偏好|要求)[：:]?)/u.test(message)
    || /^(?:只针对我个人|仅限我个人|仅针对我个人|我个人|个人)(?:的)?(?:回答|回复|分析)?(?:偏好|习惯|要求)/u.test(message);
}

function titleFrom(message) {
  const patterns = [
    /^(?:本次|这次|这一次|本轮|仅此一次|只这次)[，,:：\s]*(?:请)?(?:以|用)\s*([^，,。；;!?！？\n]{1,48}?)(?:身份|岗位|角色)(?:来)?(?:做(?:简短)?|进行)?(?:自我介绍|介绍自己|说明自己|作自我介绍)/u,
    /^(?:(?:以后|今后|长期|从现在起)[，,:：\s]*)?(?:在[^，,。；;!?！？\n]{1,24}[，,:：\s]*)?(?:你|当前助手|本助手)(?:在[^，,。；;!?！？\n]{1,16})?(?:担任|作为|被任命为|任命为|被指派为|指派为)\s*([^，,。；;!?！？\n]+)/u,
    /^(?:请)?(?:在(?:本)?(?:小组|团队|组织|部门|项目组)[^，,。；;!?！？\n]{0,16}[，,:：\s]*)?(?:把)?(?:当前助手|本助手|你)(?:的)?岗位(?:任命|指派|安排|设定)(?:为|成)?\s*([^，,。；;!?！？\n]+)/u,
    /^(?:本次|这次|本轮|临时|暂时)(?:对话|聊天|会话)?[，,:：\s]*(?:请)?(?:临时|暂时)?(?:称呼|叫|称)(?:你|助手)?(?:为|作)?\s*([^，,。；;!?！？\n]+)/u,
    /^(?:本次|这次|本轮|临时|暂时)(?:对话|聊天|会话)?[，,:：\s]*(?:请)?(?:你|助手)(?:的)?(?:岗位|身份)?(?:是|设为|作为|担任)\s*([^，,。；;!?！？\n]+)/u,
    /^(?:本次|这次|本轮|临时|暂时)(?:对话|聊天|会话)?[，,:：\s]*(?:请)?(?:把)?(?:你|助手)(?:的)?(?:岗位|身份)?(?:临时|暂时)?(?:设为|改为|称为|叫做)\s*([^，,。；;!?！？\n]+)/u,
    /^(?:身份纠正|身份更正|岗位纠正)[：:\s]*(?:你是|岗位是|身份是)\s*([^，,。；;!?！？\n]+)/u,
    /^你是\s*([^，,。；;!?！？\n]+)[，,；;](?:但|并且|同时)?(?:不是|并非)\s*(?:[\p{L}\p{N}._-]+\s+)?(?:Agent|运行框架|模型|厂商|供应商)/iu,
    /^(?:请)?(?:身份纠正[：:\s]*)?(?:把)?(?:你的?)?(?:岗位|身份)(?:名称|称呼)?\s*(?:纠正|改(?:为|成)|调整(?:为|成)|设(?:为|成)|称为|叫(?:做)?|应(?:改(?:为|成)|称(?:为)|为)|应该(?:改(?:为|成)|称(?:为)|为)|就是|是)\s*([^，,。；;!?！？\n]+)/u,
    /^(?:以后|今后|往后|之后)\s*(?:请)?(?:你)?(?:称自己|自称|称呼自己)(?:为)?\s*([^，,。；;!?！？\n]+)/u,
    /^(?:请)?(?:以后|今后|往后|之后)?(?:把)?(?:你的?)?(?:岗位|身份)(?:名称)?\s*(?:改(?:为|成)|调整(?:为|成)|设(?:为|成)|叫(?:做)?|换(?:成|为))\s*([^，,。；;!?！？\n]+)/u,
    /^(?:以后|今后|往后|之后)(?:你)?(?:就是|作为|担任)\s*([^，,。；;!?！？\n]+)/u,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (match) {
      const title = match[1].trim().replace(/^[“「『"]|[”」』"]$/gu, '').replace(/(?:吧|啦|呢|呀|哦)$/u, '').trim();
      if (title) return title;
    }
  }
  return null;
}

function cancellationScopeRecords(message, records) {
  if (/(?:项目[\s\S]{0,40}(?:知识|事实|步骤|操作)|(?:知识|事实|步骤|操作)[\s\S]{0,40}项目)/u.test(message)) return records.filter(record => record.scope === 'company' && record.value?.project && message.includes(record.value.project));
  if (/(?:只针对|仅限|仅针对)我个人|我个人的|我的(?:回答|回复|分析)?(?:偏好|结论优先|方法|知识)/u.test(message)) return records.filter(record => record.scope === 'personal');
  if (/(?:公司|全员|全体|所有人|统一)/u.test(message)) return records.filter(record => record.scope === 'company');
  const personal = records.filter(record => record.scope === 'personal');
  return personal.length ? personal : records.filter(record => record.scope === 'company');
}

function methodForCancellation(message, activeRecords) {
  const matching = cancellationScopeRecords(message, activeRecords.filter(record => record.kind === 'method'));
  const normalized = message.toLowerCase();
  const candidates = matching.filter(record => {
    if (/(?:模型|厂商|供应商|框架)/u.test(normalized)) return /(?:模型|厂商|供应商|框架)/u.test(record.summary);
    if (/(?:样本量|样本数|数据集)/u.test(normalized)) return /(?:样本量|样本数|数据集)/u.test(record.summary);
    if (/(?:常用|常见|方法)/u.test(normalized)) return /(?:常用|常见|方法)/u.test(record.summary);
    return false;
  });
  return candidates.length === 1 ? candidates[0] : null;
}

function styleForCancellation(message, activeRecords) {
  if (!/(?:结论优先|先给结论|先说结论|结论先说|结论放(?:在)?(?:第一句|最前|开头|前面))/u.test(message)) return null;
  const candidates = cancellationScopeRecords(message, activeRecords.filter(record => record.kind === 'style' && record.summary.includes('结论优先')));
  return candidates.length === 1 ? candidates[0] : null;
}

function conditionalRecordForCancellation(message, activeRecords) {
  const kind = /(?:步骤|操作|流程)/u.test(message) ? 'procedure' : /(?:知识|事实)/u.test(message) ? 'knowledge' : null;
  if (!kind) return null;
  const candidates = cancellationScopeRecords(message, activeRecords.filter(record => record.kind === kind));
  const topicMatches = candidates.filter(record => typeof record.value?.topic === 'string' && message.includes(record.value.topic));
  const matches = topicMatches.length ? topicMatches : candidates;
  return matches.length === 1 ? matches[0] : null;
}


function appointmentTitleFrom(message) {
  const match = /^(?:以后|今后|长期|从现在起)?[，,:：\s]*(?:你|当前助手|本助手)(?:现在)?(?:的)?(?:岗位|身份)?(?:是|担任|作为)\s*([^，,。；;!?！？\n]+?)(?=\s*(?:，|,|；|;|职责|负责|工作内容|主要工作)|$)/u.exec(message);
  return match?.[1]?.trim() || null;
}

/** Extracts only supported first-party coaching forms from the current user message; files and conversation history are never inputs. */
export function extractLocalRoleIntents(value, activeRecords = []) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 4096) return [];
  const message = value.normalize('NFKC').trim();
  if (!message || quotedOnly(message) || isQuestion(message) || /^(?:转发|引用|群消息|附件|客户(?:说|发来)|文档(?:写着|内容)|材料(?:写着|内容))/u.test(message)) return [];
  const instruction = coachingText(message);
  const scope = correctionScope(message);
  const directTitle = titleFrom(instruction);
  const duties = directDuties(message);
  const result = [];
  const title = directTitle || (duties ? appointmentTitleFrom(instruction) : null);
  const identityScopeValue = title ? identityScope(message, duties, title) : null;
  const persistent = persistentDirective(message) || persistentDirective(instruction) || /^(?:我)?(?:纠正|更正|修正)(?:一下)?/u.test(message);
  if (title) result.push({ explicitCorrection: true, confidence: 1, kind: 'identity', scope: identityScopeValue, title, ...(duties && identityScopeValue !== 'company' ? { duties } : {}) });
  const noModelScope = identityScopeValue === 'temporary' ? null : identityScopeValue || scope;
  if (noModelScope && (persistent || title) && /(?:不|不要|别|无需|不必|禁止|停止)(?:主动)?(?:介绍|自报|透露|提及|说出|报告|说).{0,8}(?:模型|厂商|供应商|运行框架|框架)|(?:模型|厂商|供应商|运行框架|框架).{0,8}(?:不|不要|别)(?:介绍|自报|透露|提及|报告|说)|(?:不是|并非)(?:[\p{L}\p{N}._-]+\s+)?(?:Agent|运行框架|模型|厂商|供应商)/iu.test(instruction)) {
    result.push({ explicitCorrection: true, confidence: 1, kind: 'method', scope: noModelScope, method: 'no_model_self_report' });
  }
  const cancelling = /(?:取消|撤销|撤回|去掉|删掉|恢复默认|停止(?:该|这|此)?(?:偏好|规则|带教)|不再(?:采用|保留|执行|应用).{0,10}(?:偏好|规则|带教|常用方法|样本量|模型))/u.test(instruction);
  const cancelStyle = cancelling ? styleForCancellation(instruction, activeRecords) : null;
  if (cancelStyle) {
    result.push({ explicitCorrection: true, confidence: 1, kind: 'cancel', scope: cancelStyle.scope, targetId: cancelStyle.id });
  } else if ((persistent || title) && /(?:结论优先|先给结论|先说结论|结论先说|结论放(?:在)?(?:第一句|最前|开头|前面)|先把结论)/u.test(instruction)) {
    const style = /(?:不要|别|不再|不需要).{0,8}(?:先给结论|先说结论|结论优先|结论放)/u.test(instruction) ? 'default' : 'conclusionFirst';
    result.push({ explicitCorrection: true, confidence: 1, kind: 'style', scope, style });
  }
  if (cancelling) {
    const conditionalTarget = conditionalRecordForCancellation(instruction, activeRecords);
    if (conditionalTarget) result.push({ explicitCorrection: true, confidence: 1, kind: 'cancel', scope: conditionalTarget.scope, targetId: conditionalTarget.id });
    const target = methodForCancellation(instruction, activeRecords);
    if (target) result.push({ explicitCorrection: true, confidence: 1, kind: 'cancel', scope: target.scope, targetId: target.id });
    else if (/(?:岗位|身份|称呼)/u.test(instruction)) {
      const targets = cancellationScopeRecords(instruction, activeRecords.filter(record => record.kind === 'identity'));
      if (targets.length === 1) result.push({ explicitCorrection: true, confidence: 1, kind: 'cancel', scope: targets[0].scope, targetId: targets[0].id });
    }
  } else {
    if ((persistent || title) && /(?:样本量|样本数).{0,14}(?:数据集|样本不足|不够|太少|更合适|更匹配|寻找|筛选|优先)|(?:优先|先)(?:找|寻找|筛选|评估).{0,14}(?:更?合适|匹配)?.{0,8}(?:数据集|样本量)/u.test(instruction)) {
      result.push({ explicitCorrection: true, confidence: 1, kind: 'method', scope, method: 'suitable_dataset_first' });
    }
    if ((persistent || title) && /(?:方法|分析方法).{0,14}(?:常用|常见|适合研究设计|匹配研究设计|有依据)|(?:常用|常见).{0,14}方法/u.test(instruction)) {
      result.push({ explicitCorrection: true, confidence: 1, kind: 'method', scope, method: 'common_method' });
    }
  }
  return result;
}

export function unresolvedRoleIntent(value, activeRecords = [], contract) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > 4096) return false;
  const message = value.normalize('NFKC').trim();
  if (!message || quotedOnly(message) || isQuestion(message) || /^(?:转发|引用|群消息|附件|客户(?:说|发来)|文档(?:写着|内容)|材料(?:写着|内容))/u.test(message)) return false;
  const instruction = coachingText(message);
  const candidates = extractLocalRoleIntents(message, activeRecords).map(candidate => parseRoleIntent(candidate, contract));
  if (candidates.some(Boolean)) return false;
  const explicit = persistentDirective(message) || persistentDirective(instruction) || /^(?:我)?(?:纠正|更正|修正)(?:一下)?/u.test(message);
  const cancellation = /(?:取消|撤销|撤回|去掉|删掉|恢复默认|停止(?:该|这|此)?(?:偏好|规则|带教)|不再(?:采用|保留|执行|应用).{0,10}(?:偏好|规则|带教))/u.test(instruction);
  return Boolean(titleFrom(instruction) || (explicit && /(?:方法|算法|样本量|样本数|数据集|检验|分析方式|结论|模型|厂商|岗位|身份)/u.test(instruction)) || (cancellation && /(?:偏好|规则|带教|结论|方法|样本量|数据集|岗位|身份|称呼|模型)/u.test(instruction)));
}

/** Returns a current role snapshot; only approved records in company scope or the caller's personal scope can affect it. */
export function loadRoleProfile(data, userId, contract, applicableRecordIds) {
  const config = requireRoleContract(contract);
  const section = ensureRoleLearning(data, config);
  const active = section.records.filter(record => record.status === 'approved' && (sharedScopes.has(record.scope) || (record.scope === 'personal' && record.targetUserId === userId))).sort((a, b) => a.version - b.version || a.createdAt - b.createdAt);
  const company = { ...config.default, ...section.companyRole };
  if (!safeTitle(company.title, config)) company.title = config.default.title;
  if (!Object.hasOwn(config.styles, company.style)) company.style = config.default.style;
  let personalTitle = null;
  let personalDuties = null;
  const personal = { style: null, methods: new Set() };
  const companyMethods = new Set(Array.isArray(company.methods) ? company.methods.filter(method => methodEntry(config, method)) : []);
  for (const record of active) {
    if (record.kind === 'identity' && safeTitle(record.value?.title, config)) {
      if (record.scope === 'company') company.title = record.value.title;
      else {
        personalTitle = record.value.title;
        personalDuties = typeof record.value?.duties === 'string' ? record.value.duties : null;
      }
    }
    if (record.kind === 'style' && Object.hasOwn(config.styles, record.value?.style)) {
      if (record.scope === 'company') company.style = record.value.style;
      else personal.style = record.value.style;
    }
    if (record.kind === 'method' && methodEntry(config, record.value?.method)) {
      (record.scope === 'company' ? companyMethods : personal.methods).add(record.value.method);
    }
  }
  const storedPersonalVersion = data.users[userId]?.roleVersion;
  const personalVersion = Number.isSafeInteger(storedPersonalVersion) && storedPersonalVersion >= 0 ? storedPersonalVersion : 0;
  const version = section.companyVersion === 0 && personalVersion === 0 ? config.default.version : `${section.companyVersion}.${personalVersion}`;
  const profile = {
    title: personalTitle || company.title || config.default.title,
    version,
    style: personal.style || company.style || config.default.style,
    methods: [...new Set([...companyMethods, ...personal.methods])].map(method => methodEntry(config, method).value).sort(),
    ...(personalDuties ? { duties: personalDuties } : {}),
  };
  const conditional = applicableRecordIds === undefined ? active : active.filter(record => applicableRecordIds.includes(record.id));
  const facts = conditional.filter(record => record.kind === 'knowledge').map(record => ({ topic: record.value.topic, ...(record.value.project ? { project: record.value.project } : {}), claim: record.value.claim, condition: record.value.condition, exception: record.value.exception }));
  const preferences = conditional.filter(record => record.kind === 'preference').map(record => ({ topic: record.value.topic, behavior: record.value.behavior, condition: record.value.condition, exception: record.value.exception }));
  const workflows = conditional.filter(record => record.kind === 'workflow').map(record => ({ id: record.id, topic: record.value.topic, trigger: record.value.trigger, tool: record.value.tool, queryHint: record.value.queryHint, onHit: record.value.onHit, onMiss: record.value.onMiss, exception: record.value.exception }));
  const procedures = conditional.filter(record => record.kind === 'procedure').map(record => ({ id: record.id, topic: record.value.topic, ...(record.value.project ? { project: record.value.project } : {}), steps: record.value.steps, condition: record.value.condition ?? `当前任务主题明确匹配“${record.value.topic}”时`, exception: record.value.exception }));
  if (facts.length) profile.facts = facts;
  if (preferences.length) profile.preferences = preferences;
  if (workflows.length) profile.workflows = workflows;
  if (procedures.length) profile.procedures = procedures;
  return profile;
}

export function filterRoleHistory(messages, data, contract, userId, applicableRecordIds) {
  const config = requireRoleContract(contract);
  const records = (data.roleLearning?.records || []).filter(record => sharedScopes.has(record.scope) || (record.scope === 'personal' && record.targetUserId === userId));
  const retiredRecords = records.filter(record => ['revoked', 'superseded'].includes(record.status));
  const retiredTitles = retiredRecords.filter(record => record.kind === 'identity' && typeof record.value?.title === 'string').map(record => record.value.title.toLocaleLowerCase());
  const currentRecordIds = new Set(records.filter(record => record.status === 'approved').map(record => record.id));
  const retiredRecordIds = new Set(retiredRecords.map(record => record.id));
  const conditionalRecordIds = new Set(records.filter(record => ['knowledge', 'preference', 'workflow', 'procedure'].includes(record.kind)).map(record => record.id));
  const applicableIds = applicableRecordIds === undefined ? null : new Set(applicableRecordIds);
  const filtered = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const assistant = messages[index + 1];
    if (message.role === 'user' && extractLocalRoleIntents(message.content).some(intent => parseRoleIntent(intent, config))) {
      if (assistant?.role === 'assistant') index += 1;
      continue;
    }
    const staleSourceRecord = assistant?.role === 'assistant' && Array.isArray(assistant.roleRecordIds)
      && assistant.roleRecordIds.some(id => retiredRecordIds.has(id) && !currentRecordIds.has(id));
    const inapplicableConditionalSource = assistant?.role === 'assistant' && applicableIds !== null && Array.isArray(assistant.roleRecordIds)
      && assistant.roleRecordIds.some(id => conditionalRecordIds.has(id) && !applicableIds.has(id));
    const temporaryRoleAnswer = assistant?.role === 'assistant' && assistant.temporaryRole === true;
    const staleSelfIntroduction = assistant?.role === 'assistant'
      && /(?:我是|我叫|我的岗位|我担任|目前作为|当前是)/u.test(assistant.content)
      && retiredTitles.some(title => assistant.content.toLocaleLowerCase().includes(title));
    if (message.role === 'user' && assistant?.role === 'assistant' && (staleSourceRecord || inapplicableConditionalSource || temporaryRoleAnswer || staleSelfIntroduction)) {
      index += 1;
      continue;
    }
    if (temporaryRoleAnswer || staleSelfIntroduction) {
      index += 1;
      continue;
    }
    filtered.push(message);
  }
  return filtered;
}

/** Lists records by existing company/personal scopes; only owners receive pending project-procedure review text. */
export function listRoleRecords(data, userId, role, contract) {
  const section = ensureRoleLearning(data, contract);
  const owner = role === 'owner';
  return section.records.filter(record => (sharedScopes.has(record.scope) && (record.status !== 'pending' || owner || record.sourceUserId === userId)) || record.targetUserId === userId || (owner && record.scope === 'personal' && record.kind === 'identity'))
    .map(record => ({
      id: record.id,
      kind: record.kind,
      scope: record.scope,
      status: record.status,
      summary: record.summary,
      version: String(record.version),
      canApprove: owner && record.status === 'pending',
      canRevoke: record.status === 'approved' && (record.scope === 'personal' ? record.targetUserId === userId || (owner && record.kind === 'identity') : owner),
      ...(record.scope === 'company' && ['knowledge', 'procedure'].includes(record.kind) && record.value?.project ? { project: record.value.project } : {}),
      ...(owner && record.scope === 'company' && record.kind === 'procedure' && record.status === 'pending' ? { reviewDetails: { project: record.value.project || '', condition: record.value.condition, steps: record.value.steps, exception: record.value.exception } } : {}),
      ...(owner && record.scope === 'personal' && record.kind === 'identity' ? { targetLabel: record.targetUserId === userId ? '本人账号' : `员工账号 ${createHash('sha256').update(String(record.targetUserId ?? '')).digest('hex').slice(0, 12)}` } : {}),
    }));
}

function conflictsWith(record, intent, targetUserId) {
  if (record.status !== 'approved' || record.scope !== intent.scope || record.targetUserId !== targetUserId) return false;
  if (record.kind !== intent.kind) return false;
  if (intent.kind === 'method') return record.value?.method === intent.method;
  if (intent.kind === 'knowledge') return record.value?.topic === intent.topic && (record.value?.project || null) === (intent.project || null);
  if (['preference', 'workflow', 'procedure'].includes(intent.kind)) return record.value?.topic === intent.topic && (record.value?.project || null) === (intent.project || null);
  return true;
}

function supersedeActive(section, intent, targetUserId, now, exceptId, replacementId) {
  for (const entry of section.records) {
    if (entry.id !== exceptId && conflictsWith(entry, intent, targetUserId)) {
      entry.status = 'superseded';
      entry.supersededBy = replacementId;
      entry.updatedAt = now;
    }
  }
}

function restorePredecessor(section, record, now, actorId) {
  if (!record.parentId) return;
  const predecessor = section.records.find(entry => entry.id === record.parentId && entry.status === 'superseded' && entry.supersededBy === record.id);
  if (predecessor) {
    predecessor.status = 'approved';
    predecessor.reinstatedAt = now;
    predecessor.reinstatedBy = actorId;
    predecessor.updatedAt = now;
  }
}

function restoreCancelledTarget(section, cancellation, now, actorId) {
  const target = section.records.find(entry => entry.id === cancellation.value.targetId && entry.status === 'revoked' && entry.revocationRecordId === cancellation.id);
  if (!target || (target.kind === 'identity' && target.scope === 'personal')) return;
  target.status = 'approved';
  target.reinstatedAt = now;
  target.reinstatedBy = actorId;
  target.updatedAt = now;
  const predecessor = section.records.find(entry => entry.id === target.parentId && entry.status === 'approved');
  if (predecessor) {
    predecessor.status = 'superseded';
    predecessor.supersededBy = target.id;
    predecessor.updatedAt = now;
  }
}

function applyApproved(data, record, now, actorId, contract) {
  const section = ensureRoleLearning(data, contract);
  const intent = { kind: record.kind, scope: record.scope, ...(record.kind === 'method' ? { method: record.value.method } : {}), ...(['knowledge', 'preference', 'workflow', 'procedure'].includes(record.kind) ? { topic: record.value.topic, ...(record.value.project ? { project: record.value.project } : {}) } : {}) };
  if (record.kind === 'cancel') {
    const target = section.records.find(entry => entry.id === record.value.targetId && entry.status === 'approved');
    if (target && (sharedScopes.has(target.scope) ? record.scope === target.scope : target.targetUserId === record.targetUserId)) {
      target.status = 'revoked';
      target.revokerId = actorId;
      target.revokedAt = now;
      target.revocationRecordId = record.id;
      target.updatedAt = now;
      if (target.kind !== 'identity' || target.scope === 'company') restorePredecessor(section, target, now, actorId);
    }
  } else {
    const previous = section.records.filter(entry => entry.id !== record.id && conflictsWith(entry, intent, record.targetUserId)).sort((a, b) => a.version - b.version).at(-1);
    record.parentId = previous?.id || null;
    supersedeActive(section, intent, record.targetUserId, now, record.id, record.id);
  }
  if (actorId) record.approverId = actorId;
  if (sharedScopes.has(record.scope)) {
    section.companyVersion += 1;
  } else {
    const user = data.users[record.targetUserId] ||= { sessions: [] };
    user.roleVersion = (user.roleVersion || 0) + 1;
  }
}

/** Records a safe intent using the current verified role; company requests from non-owners remain pending. */
export function recordRoleIntent(data, { intent, userId, sessionId, role, id, now, contract }) {
  if (intent.kind === 'identity' && intent.scope === 'temporary') throw new Error('临时岗位身份不能持久保存。');
  const section = ensureRoleLearning(data, contract);
  const personal = intent.scope === 'personal';
  const targetUserId = personal ? userId : null;
  const status = personal || role === 'owner' ? 'approved' : 'pending';
  const version = ++section.auditVersion;
  const value = intent.kind === 'identity' ? { title: intent.title, ...(intent.duties ? { duties: intent.duties } : {}) }
    : intent.kind === 'style' ? { style: intent.style }
      : intent.kind === 'method' ? { method: intent.method }
        : intent.kind === 'knowledge' ? { topic: intent.topic, ...(intent.project ? { project: intent.project } : {}), claim: intent.claim, condition: intent.condition, exception: intent.exception }
          : intent.kind === 'preference' ? { topic: intent.topic, behavior: intent.behavior, condition: intent.condition, exception: intent.exception }
            : intent.kind === 'workflow' ? { topic: intent.topic, trigger: intent.trigger, tool: intent.tool, queryHint: intent.queryHint, onHit: intent.onHit, onMiss: intent.onMiss, exception: intent.exception }
              : intent.kind === 'procedure' ? { topic: intent.topic, ...(intent.project ? { project: intent.project } : {}), steps: intent.steps, condition: intent.condition, exception: intent.exception }
                : { targetId: intent.targetId };
  if (intent.kind === 'cancel') {
    const target = section.records.find(entry => entry.id === intent.targetId && entry.status === 'approved' && entry.scope === intent.scope && (sharedScopes.has(entry.scope) || entry.targetUserId === userId));
    if (!target) throw new Error('要撤销的带教记录不存在或无权访问。');
  }
  const summary = intent.kind === 'identity' ? `岗位身份调整为“${intent.title}”`
    : intent.kind === 'style' ? (intent.style === 'conclusionFirst' ? '回答偏好：结论优先' : '回答偏好：默认顺序')
      : intent.kind === 'method' ? `方法偏好：${methodEntry(contract, intent.method).value}`
        : intent.kind === 'knowledge' ? `业务事实：${intent.project ? `项目 ${intent.project} · ` : ''}${intent.topic}；${intent.condition}时${intent.claim}；例外：${intent.exception}`
          : intent.kind === 'preference' ? `回答偏好：${intent.topic}；${intent.condition}时${intent.behavior}；例外：${intent.exception}`
            : intent.kind === 'workflow' ? `工作方法：${intent.topic}；${workflowTrigger(intent.trigger)}时先查本地知识库；命中后：${intent.onHit}；无命中：${intent.onMiss}；例外：${intent.exception}`
              : intent.kind === 'procedure' ? `操作步骤：${intent.project ? `项目 ${intent.project} · ` : ''}${intent.topic}；适用条件：${intent.condition ?? `当前任务主题明确匹配“${intent.topic}”时`}`
                : '撤销指定带教';
  const record = { id, kind: intent.kind, scope: intent.scope, targetUserId, sourceUserId: userId, sourceSessionId: sessionId, status, summary, value, version, createdVersion: version, parentId: intent.kind === 'cancel' ? intent.targetId : null, createdAt: now, updatedAt: now };
  section.records.push(record);
  if (status === 'approved') applyApproved(data, record, now, userId, contract);
  return record;
}

/** Approves or revokes a visible proposal using the request's freshly verified role. */
export function decideRoleRecord(data, { id, decision, userId, role, now, contract }) {
  const section = ensureRoleLearning(data, contract);
  const record = section.records.find(entry => entry.id === id);
  if (!record) return { status: 'not-found' };
  if (sharedScopes.has(record.scope) && role !== 'owner') return { status: 'forbidden' };
  if (decision === 'approve' && role !== 'owner') return { status: 'forbidden' };
  if (decision === 'revoke' && record.scope === 'personal' && record.targetUserId !== userId && !(role === 'owner' && record.kind === 'identity')) return { status: 'forbidden' };
  if (record.status !== 'pending' && !(decision === 'revoke' && record.status === 'approved')) return { status: 'conflict' };
  record.updatedAt = now;
  record.version = ++section.auditVersion;
  if (decision === 'approve') {
    record.status = 'approved';
    applyApproved(data, record, now, userId, contract);
  } else {
    record.status = 'revoked';
    record.revokerId = userId;
    record.revokedAt = now;
    if (record.kind === 'cancel') restoreCancelledTarget(section, record, now, userId);
    else if (record.kind !== 'identity' || record.scope === 'company') restorePredecessor(section, record, now, userId);
    if (sharedScopes.has(record.scope)) section.companyVersion += 1;
    else {
      const user = data.users[record.targetUserId] ||= { sessions: [] };
      user.roleVersion = (user.roleVersion || 0) + 1;
    }
  }
  return { status: record.status, record };
}
