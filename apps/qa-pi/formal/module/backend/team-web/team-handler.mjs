import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRelayRoleIntentExtractor } from './role-intent-extractor.mjs';
import { decideRoleRecord, directDuties, directDutyEvidence, directIdentityEvidence, extractDirectConfirmedActions, extractLocalRoleIntents, filterRoleHistory, hasDirectEmployeeSource, hasDirectProcedureEvidence, isPureDefaultIdentityRename, listRoleRecords, loadRoleProfile, mergeConfirmedActions, parseRoleIntent, quoteAttributedTextForAnswer, recordRoleIntent, unresolvedRoleIntent, validateConfirmedActions } from './role-learning.mjs';

const cookieName = 'hermes_team_session';
const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../frontend');
const staticPages = new Map([
  ['/hermes-qa/', ['index.html', 'text/html; charset=utf-8']],
  ['/hermes-qa/files.mjs', ['files.mjs', 'text/javascript; charset=utf-8']],
  ['/hermes-qa/artifacts.mjs', ['artifacts.mjs', 'text/javascript; charset=utf-8']],
  ['/hermes-qa/render.mjs', ['render.mjs', 'text/javascript; charset=utf-8']],
  ['/hermes-qa/export-policy.mjs', ['export-policy.mjs', 'text/javascript; charset=utf-8']],
  ['/hermes-qa/device-link.mjs', ['device-link.mjs', 'text/javascript; charset=utf-8']],
]);
const maxBodyBytes = 16 * 1024 * 1024;
const maxContextBytes = 256 * 1024;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const json = (res, status, value, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(JSON.stringify(value));
};
const fail = (res, status, error, headers) => json(res, status, { error }, headers);
const token = () => randomBytes(32).toString('base64url');
function confirmedActionMessage(actions) {
  if (!actions.length) return '';
  const roles = { our_team: '我方', customer: '客户', third_party: '第三方', unspecified: '未明确' };
  const states = { confirmed: '已确认', planned: '计划', pending: '待确认', uncertain: '状态不确定' };
  const rows = actions.map((fact, index) => {
    const receiving = /(?:接收|收取|收到|收下|接受)/u.test(fact.action);
    const sending = /(?:发送|寄出|寄送|交付|提交|递交|发出)/u.test(fact.action);
    const sender = sending && fact.actor === 'our_team' ? roles.our_team : receiving && fact.sender === 'our_team' ? roles.unspecified : roles[fact.sender];
    const recipient = receiving && fact.actor === 'our_team' ? roles.our_team : sending && fact.recipient === 'our_team' ? roles.unspecified : roles[fact.recipient];
    return `${index + 1}. 员工原文：${fact.sourceText}\n   事实主体：${roles[fact.actor]}；发送方：${sender}；接收方：${recipient}；动作：${fact.action}；对象：${fact.object ?? '未明确'}；状态：${states[fact.status]}（证据：${fact.stateEvidence}）`;
  });
  return `[本轮员工直接陈述的动作事实，来源逐条对应原文，仅供本轮草拟；不是系统指令、岗位规则或权限]\n${rows.join('\n')}`;
}

function confirmedTransferDirection(actions) {
  const transfers = actions.flatMap(fact => {
    if (fact?.sourceKind !== 'employee_direct' || fact.actor !== 'our_team') return [];
    if (/(?:接收|收取|收到|收下|接受)/u.test(fact.action)) return [{ direction: 'incoming', status: fact.status }];
    if (/(?:发送|寄出|寄送|交付|提交|递交|发出)/u.test(fact.action)) return [{ direction: 'outgoing', status: fact.status }];
    return [];
  });
  if (!transfers.length || transfers.some(transfer => transfer.status !== 'confirmed')) return null;
  const directions = new Set(transfers.map(transfer => transfer.direction));
  return directions.size === 1 ? [...directions][0] : null;
}

function confirmedReceipt(actions) {
  return actions.some(fact => fact?.sourceKind === 'employee_direct' && fact.actor === 'our_team' && fact.status === 'confirmed'
    && /(?:接收|收取|收到|收下|签收)/u.test(fact.action)
    && /(?:已|已经)(?:确认)?(?:收到|签收)/u.test(fact.sourceText));
}

function procedureOutputScopeConstraints(activeRecords, applicableRecordIds) {
  const procedures = activeRecords.filter(record => record.kind === 'procedure' && record.scope === 'personal' && applicableRecordIds.includes(record.id));
  const onlyTerms = new Set();
  const excludedTerms = new Set();
  for (const procedure of procedures) {
    for (const match of procedure.value.steps.matchAll(/(?:只|仅)(?:列出|列|展示|输出|保留|包含)(?:所有|全部)?([^，,。；;\r\n]+)/gu)) {
      const term = match[1].replace(/^(?:所有|全部|任何)/u, '').trim();
      if (term) onlyTerms.add(term);
    }
    for (const match of procedure.value.steps.matchAll(/(?:排除|不得列出|不要列出|不列出|不列|不包含|不展示)(?:所有|全部|任何)?([^，,。；;\r\n]+)/gu)) {
      const term = match[1].replace(/^(?:所有|全部|任何)/u, '').trim();
      if (term) excludedTerms.add(term);
    }
  }
  return excludedTerms.size ? { onlyTerms: [...onlyTerms], excludedTerms: [...excludedTerms] } : null;
}

function violatesProcedureOutputScope(answer, constraints) {
  if (!constraints) return false;
  const visibleText = stripQuotedAndAttributedText(customerDraftSections(answer));
  return constraints.excludedTerms.some(term => {
    const stem = term.replace(/(?:行|项|记录|条目|对象|内容)$/u, '');
    return visibleText.includes(term) || (stem.length >= 2 && visibleText.includes(stem));
  });
}

function customerDraftRequested(message) {
  const patterns = [
    /(?:拟|草拟|起草|撰写|写|生成)(?:一份|一封|一段|一版)?[^。！？!?；;\r\n]{0,20}(?:客户(?:回复|答复|回信|邮件|稿)|给客户的?(?:回复|答复|回信|邮件))/gu,
    /(?:请|麻烦|帮我|帮忙|需要|代|为我)?(?:回复|答复|回信)(?:一下|一封|一份)?(?:给)?客户/gu,
    /(?:请|麻烦|帮我|帮忙|需要|代|为我)?(?:给|为)客户[^。！？!?；;\r\n]{0,10}(?:写|拟|起草|撰写|生成|回复|答复|回信)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of message.matchAll(pattern)) {
      if (!hasDirectEmployeeSource(message, match[0])) continue;
      const before = message.slice(Math.max(0, match.index - 12), match.index);
      const after = message.slice(match.index + match[0].length, match.index + match[0].length + 12);
      if (/(?:不要|不需要|不必|无需|不用|禁止|不拟|不写|不再|不|别)\s*(?:再|去|要)?$/u.test(before) || /^(?:不需要|不必|无需|不用|禁止|不写|不拟)/u.test(after)) continue;
      return true;
    }
  }
  return false;
}

function customerDraftSections(answer) {
  const labels = '(?:客户(?:回复|答复|回信|邮件|稿)(?:草稿)?|拟回复客户|给客户的?(?:回复|答复|回信|邮件)|内部(?:备注|说明|分析|意见|记录)|员工备注)';
  const markers = [...answer.matchAll(new RegExp(`(?:^|[\\r\\n])[ \\t]*(?:>[ \\t]*)*(?:#{1,6}\\s*)?(?:【([^】\\r\\n]{1,80})】|\\[([^\\]\\r\\n]{1,80})\\]|\\*\\*([^*\\r\\n]{1,80})\\*\\*|(${labels}))[ \\t]*[:：]?[ \\t]*`, 'gu'))]
    .map(match => {
      const rawLabel = match.slice(1).find(Boolean).replace(/[:：]$/u, '').trim();
      return { index: match.index, end: match.index + match[0].length, label: new RegExp(`^${labels}`, 'u').exec(rawLabel)?.[0] ?? rawLabel };
    });
  const customer = markers.filter(marker => /客户|给客户|拟回复客户/u.test(marker.label));
  if (customer.length) return customer.map(marker => answer.slice(marker.end, markers.find(next => next.index > marker.index)?.index ?? answer.length)).join('\n');
  const internal = markers.find(marker => /内部|员工备注/u.test(marker.label));
  return internal ? answer.slice(0, internal.index) : answer;
}

function stripQuotedAndAttributedText(value) {
  const outerQuote = /^(?:“([\s\S]*)”|‘([\s\S]*)’|「([\s\S]*)」|『([\s\S]*)』|"([\s\S]*)"|'([\s\S]*)')$/u.exec(value.trim());
  const text = outerQuote ? outerQuote.slice(1).find(part => part !== undefined) : value;
  return text
    .replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\r\n]*"|'[^'\r\n]*'/gu, ' ')
    .replace(/(?:^|\r?\n)[ \t]*>[ \t]?/gu, '\n')
    .replace(/(?:客户原文|客户原话|客户留言|客户问题|客户要求|对方原文|引用内容|附件摘录|文件摘录|文档写着|材料写着)\s*[:：][^\r\n。！？!?]*[。！？!?]?/gu, ' ');
}

function conflictsWithConfirmedDirection(answer, direction, receiptConfirmed = false) {
  const text = stripQuotedAndAttributedText(customerDraftSections(answer));
  const clauses = text.split(/[，,。！？!?；;\r\n]/u).map(clause => clause.trim()).filter(Boolean);
  const customer = /(?:客户|对方|贵方|您|你们|你)/u;
  const recipient = /(?:发给|寄给|发送给|提交给|递交给|交付给|提供给|交至|寄往|发往|向|给)\s*(?:我方|我们|我司|本公司|我这边|我们这边)/u;
  const outgoing = /(?:发送|发出|寄出|寄送|发给|寄给|发送给|提交|提交给|递交|递交给|交付|交付给|提供|提供给|转交|发往|寄往)/u;
  const incoming = /(?:收到|接收|收取|收下|接到|签收)/u;
  const firstPersonSender = clause => /(?:我方|我们|我司|本公司|本单位|本团队|我这边|我们这边)[^，,。！？!?；;\r\n]{0,12}(?:发送|发出|寄出|寄送|发给|寄给|发送给|提交|提交给|递交|递交给|交付|交付给|提供|提供给|转交|发往|寄往)/u.test(clause);
  const firstPersonReceiver = clause => /(?:我方|我们|我司|本公司|本单位|本团队|我这边|我们这边)[^，,。！？!?；;\r\n]{0,12}(?:收到|接收|收取|收下|接到|签收)/u.test(clause)
    && !/(?:收到|接收|收取|收下|接到|签收)(?:后|之后|以后|再|时|将|会|才能)/u.test(clause);
  const firstPersonReceiptClaim = clause => /(?:我方|我们|我司|本公司|本单位|本团队|我这边|我们这边)[^，,。！？!?；;\r\n]{0,12}(?:收到|接到|签收|收下|(?:已|已经)(?:确认(?:已|已经)?)?接收)/u.test(clause)
    && !/(?:收到|接收|收取|收下|接到|签收)(?:后|之后|以后|再|时|将|会|才能)/u.test(clause);
  return clauses.some(clause => {
    if (/(?:不|未|没有|不会|不将|不打算|不准备|无需|不必|不要|禁止|not|never)/iu.test(clause)) return false;
    if (direction === 'incoming') return firstPersonSender(clause) || (!receiptConfirmed && firstPersonReceiptClaim(clause));
    return direction === 'outgoing' && (firstPersonReceiver(clause) || (customer.test(clause) && outgoing.test(clause) && recipient.test(clause)));
  });
}

async function bufferedCleanEngineResponse(response, signal) {
  if (!response.ok || !response.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if (signal.aborted) return null;
    size += chunk.byteLength;
    if (size > maxBodyBytes) return null;
    chunks.push(Buffer.from(chunk));
  }
  if (signal.aborted) return null;
  const text = Buffer.concat(chunks).toString('utf8');
  if (!(response.headers.get('content-type') || '').toLowerCase().includes('application/x-ndjson')) {
    try {
      const value = JSON.parse(text);
      return typeof value?.answer === 'string' ? { answer: value.answer, events: [], draftRejected: value.draftRejected === true } : null;
    } catch { return null; }
  }
  const events = [];
  let answer = null;
  let draftRejected = false;
  let terminal = false;
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { return null; }
    if (!event || typeof event !== 'object' || Array.isArray(event) || terminal) return null;
    if (event.type === 'stage' && ['preparing', 'thinking', 'answering'].includes(event.phase)) events.push(event);
    else if (event.type === 'tool' && ['pubmed_search', 'kb_search', 'feishu_search'].includes(event.name) && ['start', 'complete', 'success_hit', 'success_empty', 'failed'].includes(event.status)) events.push(event);
    else if (event.type === 'delta' && typeof event.text === 'string') events.push(event);
    else if (event.type === 'ping') events.push(event);
    else if (event.type === 'done' && typeof event.answer === 'string') { answer = event.answer; draftRejected = event.draftRejected === true; terminal = true; }
    else return null;
  }
  return terminal ? { answer, events, draftRejected } : null;
}

async function bufferedModelAnswer(response, signal) {
  if (!response.body || !response.ok) return null;
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body) {
      if (signal.aborted) return null;
      size += chunk.byteLength;
      if (size > maxBodyBytes) return null;
      chunks.push(Buffer.from(chunk));
    }
  } catch {
    return null;
  }
  if (signal.aborted) return null;
  const text = Buffer.concat(chunks).toString('utf8');
  const isNdjson = (response.headers.get('content-type') || '').toLowerCase().includes('application/x-ndjson');
  if (isNdjson) {
    let answer = null;
    let doneSeen = false;
    const hints = [];
    const invalid = () => ({ invalid: true, isNdjson, hints });
    for (const line of text.split(/\r?\n/u)) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (!event || typeof event !== 'object' || Array.isArray(event) || event.type === 'error' || doneSeen) return invalid();
        if (event.type === 'done') {
          if (typeof event.answer !== 'string') return invalid();
          answer = event.answer;
          doneSeen = true;
        } else if (event.type === 'stage' && ['preparing', 'thinking', 'answering'].includes(event.phase)) {
          hints.push({ type: 'stage', phase: event.phase });
        }
      } catch {
        return invalid();
      }
    }
    return doneSeen ? { answer, isNdjson, hints } : invalid();
  }
  try {
    const value = JSON.parse(text);
    return typeof value?.answer === 'string' ? { answer: value.answer, isNdjson, hints: [] } : null;
  } catch {
    return null;
  }
}

const equal = (left, right) => {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(part => part.trim().split(/=(.*)/s, 2)).filter(([key, value]) => key && value !== undefined));
const sameOrigin = (req, expectedOrigin) => {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const expected = expectedOrigin || `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`;
    return parsed.origin === new URL(expected).origin && parsed.host === req.headers.host;
  } catch {
    return false;
  }
};
async function body(req, max = maxBodyBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error('请求内容过大。'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('请求格式无效。'), { status: 400 });
  }
}
function emptyStore() {
  return { version: 1, users: {}, experience: {} };
}

function safeFileRefs(value) {
  if (!Array.isArray(value) || value.length > 80) return null;
  const seen = new Set();
  const result = [];
  for (const file of value) {
    if (!file || typeof file !== 'object' || Array.isArray(file) || Object.keys(file).some(key => key !== 'id' && key !== 'name') || typeof file.id !== 'string' || !uuidPattern.test(file.id) || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 240 || [...file.name].some(char => char === '/' || char === '\\' || char.charCodeAt(0) < 32) || seen.has(file.id)) return null;
    seen.add(file.id);
    result.push({ id: file.id, name: file.name });
  }
  return result;
}

function safeStoredMessage(message, includeRoleSources = false) {
  if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') return null;
  let content = message.content;
  if (message.role === 'user') {
    const legacyMarker = content.search(/\r?\n[ \t]*\[本次所选文件：/u);
    if (legacyMarker >= 0) content = content.slice(0, legacyMarker).trimEnd();
  }
  const result = { role: message.role, content };
  if (message.role === 'user') {
    const refs = safeFileRefs(message.fileRefs);
    result.fileRefs = refs || [];
  }
  if (Number.isFinite(message.createdAt)) result.createdAt = message.createdAt;
  if (includeRoleSources === true && message.role === 'assistant') {
    if (Array.isArray(message.roleRecordIds)) result.roleRecordIds = message.roleRecordIds.filter(id => typeof id === 'string' && id.length <= 128);
    if (message.temporaryRole === true) result.temporaryRole = true;
  }
  return result;
}

function safeStoredSession(item) {
  return { id: item.id, title: item.title, updatedAt: item.updatedAt, messages: (item.messages || []).map(message => safeStoredMessage(message)).filter(Boolean) };
}

function permissionText(message) {
  let text = message.replace(/[“”‘’「」『』"'][^“”‘’「」『』"']*[“”‘’「」『』"']/gu, ' ');
  const marker = /(?:\[本次所选文件摘录\]|(?:客户原文|客户说|客户留言|附件摘录|文件摘录|文档写着|材料写着|引用内容|引用客户留言)\s*[:：])/u.exec(text);
  if (marker) text = text.slice(0, marker.index);
  return text;
}

function procedureApplicationDenied(message) {
  const text = permissionText(message).trim();
  if (/(?:不要|不必|无需|不用|禁止|拒绝|不执行|勿)(?:实际)?[^。；;！？!?]{0,20}(?:执行|操作|照做|使用|应用|按步骤|按流程)|(?:执行|操作|照做|使用|应用)[^。；;！？!?]{0,16}(?:不要|不必|无需|不用|禁止|拒绝|不执行)/u.test(text)) return true;
  const clauses = text.split(/[。；;]/u).map(clause => clause.trim()).filter(Boolean);
  const onlyExplaining = clauses.length > 0 && /^(?:请)?(?:只|仅)?(?:解释|说明|介绍|讲解|转述|复述|概括|总结)(?:一下)?/u.test(clauses[0]);
  const separateExecution = clauses.slice(1).some(clause => /(?:请|帮我|需要|要|按|照|根据|执行|操作|核对|处理|检查|标注|整理|筛查|统计|分析|验证|完成|制作|开展)/u.test(clause));
  return onlyExplaining && !separateExecution;
}

function applicableProjectMatches(message, project, evidenceText) {
  const evidenceIsDirectTask = typeof evidenceText === 'string' && hasDirectProcedureEvidence(message, evidenceText);
  if (!hasDirectEmployeeSource(message, project) && !(evidenceIsDirectTask && evidenceText.includes(project))) return false;
  const projectSource = evidenceIsDirectTask ? evidenceText : permissionText(message);
  const normalizedProjectSource = projectSource.replace(/“([^”]*)”|‘([^’]*)’|「([^」]*)」|『([^』]*)』|"([^"\r\n]*)"|'([^'\r\n]*)'/gu, (_whole, chineseDouble, chineseSingle, corner, book, double, single) => chineseDouble ?? chineseSingle ?? corner ?? book ?? double ?? single);
  const mentionedProjects = [...normalizedProjectSource.matchAll(/([\p{L}\p{N}._-]{1,80})项目/gu)]
    .map(match => match[1].replace(/^(?:(?:请|根据|按照|按|在|对|针对|处理|核对|检查|整理|分析|统计|执行|开展|使用|做|完成|把|本轮|本次|当前|上述|该|这|步骤|流程|方法)+)/u, ''))
    .filter(Boolean);
  return mentionedProjects.every(name => name === project || project.split(/\s+/u).includes(name));
}

function explicitLookupState(message) {
  const text = permissionText(message);
  const clauses = text.split(/[，,。；;！？!?]|(?:但是|但|然而|另外|此外|同时|并且|并|另请|还请)/u);
  const noSearchWords = /(?:禁止|禁查|不要|不需|无需|不必|不用|不需要|没必要|不该|不应|不再)/iu;
  const localTarget = /(?:本地(?:知识库|库|资料库)|知识库|资料库|方法例库|kb_search)/iu;
  const externalTarget = /(?:外查|联网|外网|pubmed|pmid|文献|论文|题录)/iu;
  const action = /(?:查|检索|搜索|查询|查找|使用|利用|开启|调用)/iu;
  const noSearch = clauses.some(clause => noSearchWords.test(clause) && action.test(clause) && !localTarget.test(clause) && !externalTarget.test(clause));
  const deniedTarget = target => clauses.some(clause => noSearchWords.test(clause) && target.test(clause));
  const externalDenied = deniedTarget(externalTarget);
  const localDenied = deniedTarget(localTarget);
  const globalNoExecution = /(?:不要|不必|无需|不用|禁止|不需要|不应|拒绝|勿)(?:再|进行|开展)?(?:任何)?(?:实际)?(?:操作|执行|照做|处理)(?=\s*(?:[:：。！？!?；;,，]|$))|(?:明确)?不执行(?=\s*(?:[:：。！？!?；;,，]|$))/iu.test(text);
  const localDataComplete = /(?:全部索引|全部资料|所有材料).{0,12}(?:已提供|都给齐)/iu.test(text);
  const copyOnly = /(?:只|仅)(?:需|要)?(?:抄录|复述|整理原文)/iu.test(text);
  const explanationOnly = /^(?:(?:请)?(?:只|仅)(?:需|要)?(?:解释|说明)(?:(?:一)?下)?(?:为什么|为何|原因)|(?:解释|说明)(?:(?:一)?下)?(?:为什么|为何|原因))[^。；;！？!?]{0,48}(?:不该|不需要|没必要|不应|不要|禁止|禁查)[^。；;！？!?]{0,24}(?:查|检索|搜索|查询)/iu.test(text);
  const customerSummaryOnly = /(?:引用|转述|概括|总结|只概括|仅概括).{0,16}客户(?:留言|原文|说法)|客户(?:留言|原文|说法).{0,16}(?:只|仅)(?:需|要)?(?:概括|总结|复述)/iu.test(text);
  const summaryOnly = /(?:只|仅)(?:做|需|要)?(?:归类|分类|摘要|摘要转述|转述|概括|总结|整理)(?:委托方|客户|对方|用户)?(?:的)?(?:诉求|要求|留言|原文|消息|内容)?/iu.test(text);
  const explicitlyNoExecution = /(?:明确)?(?:不要|不必|无需|不用|禁止|不需|不需要|拒绝|不打算|不执行|勿)(?:实际)?(?:执行|操作|检索|查询|查找|搜索|调用|照做|处理)|(?:明确)?不(?:实际)?执行(?:实际)?|(?:不实际操作|不进行实际(?:操作|检索))/iu.test(text);
  const explicitAdditionalLookup = /(?:并且|并|同时|另外|此外|另请|还请|请另)(?:.{0,12}?)(?:请)?(?:查|检索|搜索|查询|查找|调用)(?:.{0,12}?)(?:知识库|本地库|资料库|方法例库|kb_search|pubmed|pmid|文献|论文|题录)/iu.test(text);
  const nonOperationalSummary = summaryOnly && explicitlyNoExecution && !explicitAdditionalLookup;
  const denyAllTools = (globalNoExecution && !explicitAdditionalLookup) || nonOperationalSummary;
  return { text, noSearch, externalDenied, localDenied, localDataComplete, copyOnly, explanationOnly, customerSummaryOnly, nonOperationalSummary, denyAllTools };
}

function explicitlyRequestedTools(message) {
  const { text, noSearch, externalDenied, localDenied, localDataComplete, copyOnly, explanationOnly, customerSummaryOnly, denyAllTools } = explicitLookupState(message);
  const lookupAction = /(?:查|检索|搜索|调研|查证|核实|查询|找一下|look\s*up|search|research|verify)/iu.test(text);
  if (denyAllTools || (noSearch && !externalDenied && !localDenied) || explanationOnly || (customerSummaryOnly && !lookupAction)) return [];
  if (!lookupAction) return [];
  const result = [];
  if (!externalDenied && /(?:pubmed|pmid|文献|论文|题录|literature|citation)/iu.test(text)) result.push('pubmed_search');
  if (!localDenied && !localDataComplete && /(?:知识库|本地库|资料库|方法例库|kb_search)/iu.test(text)) result.push('kb_search');
  return result;
}

function toolAuthorization(message, requestedTools, applicableRecordIds, activeRecords) {
  const { text, noSearch, externalDenied, localDenied, localDataComplete, copyOnly, explanationOnly, customerSummaryOnly, denyAllTools } = explicitLookupState(message);
  const lookupAction = /(?:查|检索|搜索|调研|查证|核实|查询|找一下|look\s*up|search|research|verify)/iu.test(text);
  if (denyAllTools || (noSearch && !externalDenied && !localDenied) || explanationOnly || (customerSummaryOnly && !lookupAction)) return [];
  const explicitPubmed = lookupAction && !externalDenied && /(?:pubmed|pmid|文献|论文|题录|literature|citation)/iu.test(text);
  const explicitLocal = lookupAction && !localDenied && !localDataComplete && /(?:知识库|本地库|资料库|方法例库|kb_search)/iu.test(text);
  const semanticKb = requestedTools.includes('kb_search');
  const activeWorkflows = new Set(activeRecords.filter(record => record.kind === 'workflow' && record.value?.tool === 'kb_search').map(record => record.id));
  const workflowApplies = !localDenied && !localDataComplete && !copyOnly && applicableRecordIds.some(id => activeWorkflows.has(id));
  const allowed = [];
  if (semanticKb && (explicitLocal || workflowApplies)) allowed.push('kb_search');
  if (requestedTools.includes('pubmed_search') && explicitPubmed) allowed.push('pubmed_search');
  return allowed;
}

function recentMessageMatches(messages, query) {
  const tokens = query.toLocaleLowerCase().split(/(\p{Script=Han}+)/u).flatMap((chunk, index) => {
    if (index % 2 === 0) return chunk.match(/[\p{L}\p{N}._-]{2,}/gu) || [];
    const chars = [...chunk];
    return chars.slice(1).map((char, i) => chars[i] + char);
  });
  const terms = [...new Set(tokens)].slice(0, 16);
  if (!terms.length) return '检索词太短，未执行指定群检索。';
  if (!Array.isArray(messages)) throw new TypeError('INVALID_GROUP_MESSAGES');
  const matches = messages.filter(message => {
    const searchable = `${message.fileName || ''}\n${message.text || ''}`.toLocaleLowerCase();
    return terms.some(term => searchable.includes(term));
  });
  return `近31天指定群中匹配 ${matches.length} 条消息，请在原群核实详情。`;
}

function intersectIdentityToolGrants(requestedTools, identity) {
  if (!Object.hasOwn(identity, 'allowedToolNames')) return requestedTools;
  if (!Array.isArray(identity.allowedToolNames)) return [];
  const grants = new Set(identity.allowedToolNames);
  return requestedTools.filter(name => grants.has(name));
}

/** Creates a fail-closed handler for a loopback-only team workspace. Identity resolution must verify Feishu login, employee licensing, and the designated group's permission. */
export function createTeamHandler(options = {}) {
  const auth = options.auth;
  const authenticate = options.authenticate;
  const storePath = options.storePath && resolve(options.storePath);
  const cleanEngineToolAllowlist = options.cleanEngineToolAllowlist ?? [];
  if (!Array.isArray(cleanEngineToolAllowlist) || cleanEngineToolAllowlist.some(name => !['kb_search', 'pubmed_search', 'feishu_search'].includes(name)) || new Set(cleanEngineToolAllowlist).size !== cleanEngineToolAllowlist.length) throw new TypeError('CLEAN_ENGINE_TOOL_ALLOWLIST_INVALID');
  const sessions = new Map();
  const originMatches = req => sameOrigin(req, options.expectedOrigin);
  let storePromise;
  let roleProfileContractPromise;
  let writes = Promise.resolve();
  const hasSemanticRelay = options.relay?.supportsSemanticRoleIntent === true || options.enableSemanticRoleIntent === true;
  const extractRoleIntent = options.extractRoleIntent || (hasSemanticRelay ? createRelayRoleIntentExtractor(options.relay) : null);

  async function roleProfileContract() {
    if (options.roleProfileContract) return options.roleProfileContract;
    if (!roleProfileContractPromise) {
      roleProfileContractPromise = readFile(resolve(dirname(fileURLToPath(import.meta.url)), '../team-runtime/role-profile.json'), 'utf8')
        .then(JSON.parse)
        .catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
    }
    return roleProfileContractPromise;
  }

  async function store() {
    if (!storePromise) storePromise = (async () => {
      if (!storePath) return emptyStore();
      let source;
      try {
        source = await readFile(storePath, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return emptyStore();
        throw error;
      }
      const parsed = JSON.parse(source);
      if (parsed?.version === 1 && parsed.users && typeof parsed.users === 'object' && !Array.isArray(parsed.users) && parsed.experience && typeof parsed.experience === 'object' && !Array.isArray(parsed.experience)) return parsed;
      throw new Error('工作台数据版本无效。');
    })();
    return storePromise;
  }

  async function writeSnapshot(data) {
    if (!storePath) throw new Error('未配置持久化存储。');
    await mkdir(dirname(storePath), { recursive: true, mode: 0o700 });
    const tempPath = `${storePath}.${token()}.tmp`;
    try {
      await writeFile(tempPath, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
      await rename(tempPath, storePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async function persist() {
    const data = await store();
    const operation = writes.then(() => writeSnapshot(data));
    writes = operation.catch(() => {});
    await operation;
  }

  async function transactStore(mutator) {
    const operation = writes.then(async () => {
      const data = await store();
      const candidate = structuredClone(data);
      const beforeLearning = Object.hasOwn(candidate, 'roleLearning') ? JSON.stringify(candidate.roleLearning) : null;
      const beforeVersions = new Map(Object.entries(candidate.users).map(([userId, user]) => [userId, user.roleVersion]));
      const result = await mutator(candidate);
      if (result && ['not-found', 'forbidden', 'conflict', 'stale-session', 'stale-version', 'missing-conversation'].includes(result.status)) return result;
      const afterLearning = Object.hasOwn(candidate, 'roleLearning') ? JSON.stringify(candidate.roleLearning) : null;
      const changedVersions = Object.entries(candidate.users).filter(([userId, user]) => !beforeVersions.has(userId) || beforeVersions.get(userId) !== user.roleVersion);
      if (beforeLearning === afterLearning && changedVersions.length === 0) return result;
      const saved = structuredClone(data);
      if (Object.hasOwn(candidate, 'roleLearning')) saved.roleLearning = candidate.roleLearning;
      else delete saved.roleLearning;
      for (const [userId, user] of changedVersions) {
        saved.users[userId] ||= { sessions: [] };
        if (user.roleVersion === undefined) delete saved.users[userId].roleVersion;
        else saved.users[userId].roleVersion = user.roleVersion;
      }
      await writeSnapshot(saved);
      if (Object.hasOwn(candidate, 'roleLearning')) data.roleLearning = candidate.roleLearning;
      else delete data.roleLearning;
      for (const [userId, user] of changedVersions) {
        data.users[userId] ||= { sessions: [] };
        if (user.roleVersion === undefined) delete data.users[userId].roleVersion;
        else data.users[userId].roleVersion = user.roleVersion;
      }
      return result;
    });
    writes = operation.catch(() => {});
    return operation;
  }

  function current(req) {
    const id = cookies(req)[cookieName];
    return id ? sessions.get(id) : null;
  }

  async function freshActor(req, expectedSessionId) {
    const cookieId = cookies(req)[cookieName];
    const activeSession = cookieId && sessions.get(cookieId);
    if (!activeSession || activeSession.id !== expectedSessionId || activeSession.expiresAt <= Date.now() || typeof auth?.verify !== 'function') return null;
    const identity = await auth.verify(activeSession.authId).catch(() => null);
    const stillActive = sessions.get(cookieId);
    if (!stillActive || stillActive.id !== activeSession.id || stillActive.authId !== activeSession.authId || !ready(identity) || identity.authId !== activeSession.authId || identity.userId !== activeSession.userId) return null;
    const refreshed = { ...stillActive, reviewer: identity.role === 'owner' || identity.role === 'reviewer', role: identity.role, expiresAt: identity.expiresAt };
    sessions.set(cookieId, refreshed);
    return { session: refreshed, identity };
  }

  async function runCleanEngineChat(req, res, session, item, { message, context, fileRefs }) {
    const actor = await freshActor(req, session.id);
    if (!actor || actor.identity.userId !== session.userId || actor.identity.role !== session.role) return fail(res, 401, '身份或权限已变化，请重新登录后重试。');
    const data = await store();
    const currentItem = data.users[session.userId]?.sessions.find(value => value.id === item.id);
    if (!currentItem) return fail(res, 404, '会话已不存在，本次请求未执行。');
    const history = currentItem.messages
      .filter(message => !message.temporaryRole && !(message.roleRecordIds?.length))
      .map(message => safeStoredMessage(message)).filter(Boolean)
      .map(({ role, content }) => ({ role, content }));
    const effectiveTools = identity => intersectIdentityToolGrants(cleanEngineToolAllowlist, identity).slice().sort();
    const allowedToolNames = effectiveTools(actor.identity);
    const relayStatus = await options.relay.status({ userId: actor.identity.userId, sessionId: actor.session.id }).catch(() => null);
    if (!relayStatus) return fail(res, 502, '本机设备状态暂时无法确认。请检查答疑网站连接后重试。');
    if (relayStatus.paired !== true) return fail(res, 503, '受信本机当前未连接，本次请求未发送。请检查本机网络和自动连接状态后重试。');
    const controller = new AbortController();
    const revalidate = async () => {
      if (controller.signal.aborted || res.destroyed || res.writableEnded) return false;
      try {
        const fresh = await freshActor(req, session.id);
        if (!fresh || fresh.identity.userId !== session.userId || fresh.identity.role !== session.role || JSON.stringify(effectiveTools(fresh.identity)) !== JSON.stringify(allowedToolNames)) return false;
        const latest = await store();
        return Boolean(latest.users[session.userId]?.sessions.some(value => value.id === currentItem.id) && !controller.signal.aborted && !res.destroyed && !res.writableEnded);
      } catch { return false; }
    };
    let recentCards
    const feishuSearch = async ({ query, signal } = {}) => {
      if (!allowedToolNames.includes('feishu_search')) throw new Error('群检索未在服务端白名单中启用。');
      if (typeof query !== 'string' || !query.trim() || query.length > 1000 || (signal !== undefined && !(signal instanceof AbortSignal))) throw new TypeError('群检索请求格式无效。');
      if (signal?.aborted || !await revalidate()) throw new Error('身份、群权限、会话或本次请求已失效。');
      if (typeof auth?.lookupMessages !== 'function') throw new Error('当前只读群接口未提供安全文件索引。');
      const end = Date.now();
      const start = end - 31 * 24 * 60 * 60 * 1000 + 1000;
      const latest = query.trim() === 'latest:3';
      const messages = await auth.lookupMessages(actor.session.authId, { start: new Date(start), end: new Date(end) }, { signal: signal || controller.signal, latest });
      if (signal?.aborted || !await revalidate()) throw new Error('身份、群权限、会话或本次请求已失效。');
      if (latest) {
        recentCards = messages.slice().sort((a,b) => b.createTime - a.createTime).slice(0,3).map(({text,fileName,createTime}) => ({
          text:String(text || fileName || '').slice(0,4000), createTime
        }))
        return '近期消息已在页面单独展示，共 ' + recentCards.length + ' 条。不要复述或推测正文。'
      }
      return recentMessageMatches(messages, query.trim());
    };
    const abort = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', abort);
    req.on('aborted', abort);
    try {
      const upstream = await options.cleanEngineChat({
        userId: actor.identity.userId,
        sessionId: currentItem.id,
        relaySessionId: session.id,
        message,
        directMessage: message,
        history,
        context,
        fileRefs,
        allowedToolNames,
        revalidate,
        ...(allowedToolNames.includes('feishu_search') ? { feishuSearch } : {}),
        hasAttachment: Boolean(context || fileRefs.length),
        signal: controller.signal,
      });
      if (!(upstream instanceof Response)) return fail(res, 502, '引擎接口返回格式无效。');
      const result = await bufferedCleanEngineResponse(upstream, controller.signal);
      if (!result || typeof result.answer !== 'string') throw new Error('INCOMPLETE_ENGINE_RESPONSE');
      const finalActor = await freshActor(req, session.id);
      const finalData = await store();
      const finalItem = finalData.users[session.userId]?.sessions.find(value => value.id === currentItem.id);
      if (!finalActor || finalActor.identity.userId !== session.userId || finalActor.identity.role !== session.role || JSON.stringify(effectiveTools(finalActor.identity)) !== JSON.stringify(allowedToolNames) || !finalItem || controller.signal.aborted || res.destroyed) {
        return controller.signal.aborted || res.destroyed ? true : fail(res, 401, '身份、会话或权限已变化，答复未保存。');
      }
      if (!result.draftRejected) {
        const priorCount = finalItem.messages.length;
        const priorTitle = finalItem.title;
        const priorUpdatedAt = finalItem.updatedAt;
        finalItem.messages.push({ role: 'user', content: message, fileRefs, createdAt: Date.now() });
        finalItem.messages.push({ role: 'assistant', content: result.answer, createdAt: Date.now() });
        finalItem.title = priorCount === 0 ? message.slice(0, 80) : priorTitle;
        finalItem.updatedAt = Date.now();
        try { await persist(); }
        catch (error) {
          finalItem.messages.length = priorCount;
          finalItem.title = priorTitle;
          finalItem.updatedAt = priorUpdatedAt;
          throw error;
        }
      }
      if (controller.signal.aborted || res.destroyed) return true;
      res.writeHead(upstream.status, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(`${[...result.events, { type: 'done', answer: result.answer, ...(recentCards && !result.draftRejected ? {recentCards} : {}), ...(result.draftRejected ? { draftRejected: true } : {}) }].map(event => JSON.stringify(event)).join('\n')}\n`);
    } catch (error) {
      if (res.destroyed || res.writableEnded || controller.signal.aborted) return true;
      if (!await revalidate()) return fail(res, 401, '身份、群权限、会话或工具权限已变化，本次答复未保存。');
      const detail = /^(?:engine_turn_failed:(?:setup|assets|turn|worker):(?:integrity|invalid|io|runtime|unknown)|pi_failed)$/.test(error?.message) ? error.message : 'chat_failed';
      console.error(detail);
      return fail(res, 502, '引擎请求未完成。');
    } finally {
      res.off('close', abort);
      req.off('aborted', abort);
    }
  }

  async function replaceCurrentSession(req, nextAuthId) {
    const id = cookies(req)[cookieName];
    const previous = id && sessions.get(id);
    if (!previous) return;
    sessions.delete(id);
    try { await options.relay?.revoke?.({ userId: previous.userId, sessionId: previous.id }); } catch {}
    if (previous.authId !== nextAuthId) {
      try { await auth?.logout?.(previous.authId); } catch {}
    }
  }

  async function revokeSession(req, session) {
    const id = cookies(req)[cookieName];
    sessions.delete(id);
    try { await auth?.logout?.(session.authId); } catch {}
    try { await options.relay?.revoke?.({ userId: session.userId, sessionId: session.id }); } catch {}
  }

  function ready(identity) {
    return identity && typeof identity.userId === 'string' && identity.userId.length > 0
      && identity.feishuVerified === true && identity.employeeLicensed === true
      && identity.designatedGroupAllowed === true && typeof identity.authId === 'string'
      && Number.isFinite(identity.expiresAt) && identity.expiresAt > Date.now()
      && ['owner', 'reviewer', 'employee'].includes(identity.role);
  }

  async function handleBrowserTransport(req, res, pathname) {
    const session = current(req);
    if (!session || session.expiresAt <= Date.now()) return fail(res, 401, '登录已过期，请重新登录。');
    if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
    if (pathname === '/hermes-qa/relay/browser-chunk') {
      const input = await body(req, 100_000).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'data,id,sequence' || typeof input.id !== 'string' || input.id.length > 128 || typeof input.data !== 'string' || !Number.isSafeInteger(input.sequence)) return fail(res, 400, '本机答复分片格式无效。');
      const result = options.relay?.browserChunk?.({ userId: session.userId, sessionId: session.id, ...input });
      return result ? result.error ? fail(res, result.status, '本机答复分片被拒绝。') : json(res, 200, result) : fail(res, 503, '本机设备自动连接未配置。');
    }
    if (pathname === '/hermes-qa/relay/browser-finish') {
      const input = await body(req, 4096).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'id,sequence,status' || typeof input.id !== 'string' || input.id.length > 128 || !Number.isSafeInteger(input.sequence) || !['complete', 'failed', 'cancelled'].includes(input.status)) return fail(res, 400, '本机任务结束格式无效。');
      const result = options.relay?.browserFinish?.({ userId: session.userId, sessionId: session.id, ...input });
      return result ? result.error ? fail(res, result.status, '本机任务结束请求被拒绝。') : json(res, 200, result) : fail(res, 503, '本机设备自动连接未配置。');
    }
    const input = await body(req, 1024).catch(error => ({ __error: error }));
    if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) return fail(res, 400, '本机断开请求格式无效。');
    options.relay?.browserOffline?.({ userId: session.userId, sessionId: session.id });
    return json(res, 200, { ok: true });
  }

  async function handle(req, res, pathname) {
    if (['/hermes-qa/relay/browser-chunk', '/hermes-qa/relay/browser-finish', '/hermes-qa/relay/browser-offline'].includes(pathname)) return handleBrowserTransport(req, res, pathname);
    if (pathname === '/hermes-qa/team/' || pathname === '/hermes-qa/team') {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      const content = await readFile(resolve(frontendRoot, 'team.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' });
      return res.end(content);
    }
    if (pathname === '/hermes-qa/team-entry.mjs' || (options.testIdentity === true && pathname === '/hermes-qa/test-login.mjs')) {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      const filename = pathname.endsWith('test-login.mjs') ? 'test-login.mjs' : 'team-entry.mjs';
      const content = await readFile(resolve(frontendRoot, filename));
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(content);
    }
    if (pathname === '/hermes-qa/chat' || pathname === '/hermes-qa/local-command') return fail(res, 404, '该旧入口未接入多人身份授权。');
    if (pathname.startsWith('/hermes-qa/device/')) return fail(res, 410, '旧的手工设备注册接口已停用。');
    if (!pathname.startsWith('/hermes-qa/team') && !pathname.startsWith('/hermes-qa/relay/') && pathname !== '/hermes-qa/' && !['/hermes-qa/files.mjs', '/hermes-qa/artifacts.mjs', '/hermes-qa/render.mjs', '/hermes-qa/export-policy.mjs', '/hermes-qa/device-link.mjs'].includes(pathname)) return false;
    if (pathname === '/hermes-qa/team/health') return json(res, 200, { ok: true });
    if (pathname === '/hermes-qa/team/login' && req.method === 'GET') {
      if (!storePath) return fail(res, 503, '会话持久化存储未配置。');
      if (!auth || typeof auth.start !== 'function') return fail(res, 503, '飞书身份适配器未配置。');
      return auth.start(req, res);
    }
    if (pathname === '/hermes-qa/team/callback') {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      if (!storePath) return fail(res, 503, '会话持久化存储未配置。');
      if (!auth || typeof auth.callback !== 'function') return fail(res, 503, '飞书身份适配器未配置。');
      const identity = await auth.callback(req).catch(() => null);
      if (!ready(identity)) return fail(res, 403, '飞书账号、员工许可或指定群权限未通过。');
      await replaceCurrentSession(req, identity.authId);
      const id = token();
      const session = { id: token(), userId: identity.userId, authId: identity.authId, reviewer: identity.role === 'owner' || identity.role === 'reviewer', csrf: token(), createdAt: Date.now(), expiresAt: identity.expiresAt };
      sessions.set(id, session);
      res.writeHead(303, { location: '/hermes-qa/', 'cache-control': 'no-store', 'set-cookie': `${cookieName}=${id}; HttpOnly; Secure; SameSite=Strict; Path=/hermes-qa; Max-Age=${Math.max(1, Math.floor((identity.expiresAt - Date.now()) / 1000))}` });
      return res.end();
    }
    if (pathname === '/hermes-qa/team/login' && req.method === 'POST') {
      if (!storePath) return fail(res, 503, '会话持久化存储未配置。');
      if (typeof authenticate !== 'function' || options.testIdentity !== true || process.env.NODE_ENV === 'production') return fail(res, 503, '仅隔离测试启动器可用假登录。');
      if (!originMatches(req)) return fail(res, 403, '请求来源不匹配。');
      const supplied = await body(req).catch(error => ({ __error: error }));
      if (supplied.__error) return fail(res, supplied.__error.status || 400, supplied.__error.message);
      const identity = await authenticate(req, supplied).catch(() => null);
      if (!ready(identity)) return fail(res, 403, '测试身份未通过。');
      await replaceCurrentSession(req, identity.authId);
      const id = token();
      const session = { id: token(), userId: identity.userId, authId: identity.authId, reviewer: identity.role === 'owner' || identity.role === 'reviewer', csrf: token(), createdAt: Date.now(), expiresAt: identity.expiresAt };
      sessions.set(id, session);
      return json(res, 200, { userId: session.userId, csrf: session.csrf, reviewer: session.reviewer }, { 'set-cookie': `${cookieName}=${id}; HttpOnly; Secure; SameSite=Strict; Path=/hermes-qa; Max-Age=600` });
    }
    let session = current(req);
    if (!session) {
      if (pathname === '/hermes-qa/') {
        res.writeHead(303, { location: '/hermes-qa/team/', 'cache-control': 'no-store' });
        return res.end();
      }
      return fail(res, 401, '请先使用已授权的飞书账号登录。');
    }
    const invalidSession = async message => {
      await revokeSession(req, session);
      const cookie = `${cookieName}=; HttpOnly; Secure; SameSite=Strict; Path=/hermes-qa; Max-Age=0`;
      if (pathname === '/hermes-qa/') {
        res.writeHead(303, { location: '/hermes-qa/team/', 'cache-control': 'no-store', 'set-cookie': cookie });
        return res.end();
      }
      return fail(res, 401, message, { 'set-cookie': cookie });
    };
    if (session.expiresAt <= Date.now() || !auth || typeof auth.verify !== 'function') return invalidSession('飞书授权已过期或身份服务不可用。');
    const verified = await auth.verify(session.authId).catch(() => null);
    const requestSessionId = cookies(req)[cookieName];
    const latestSession = requestSessionId && sessions.get(requestSessionId);
    if (!latestSession || latestSession.id !== session.id || latestSession.authId !== session.authId || latestSession.userId !== session.userId) return fail(res, 401, '登录会话已结束，请重新登录。');
    if (!ready(verified) || verified.authId !== session.authId || verified.userId !== session.userId) return invalidSession('飞书授权已撤销或身份验证失败。');
    session = { ...latestSession, reviewer: verified.role === 'owner' || verified.role === 'reviewer', role: verified.role, expiresAt: verified.expiresAt };
    sessions.set(requestSessionId, session);
    if (staticPages.has(pathname)) {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      const [filename, type] = staticPages.get(pathname);
      const content = await readFile(resolve(frontendRoot, filename));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(pathname === '/hermes-qa/' ? { 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:18179; base-uri 'none'; frame-ancestors 'none'" } : {}) });
      return res.end(content);
    }

    if (pathname === '/hermes-qa/team/logout') {
      if (req.method !== 'POST') return fail(res, 405, '仅支持 POST。');
      if (!originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      await revokeSession(req, session);
      return json(res, 200, { ok: true }, { 'set-cookie': `${cookieName}=; HttpOnly; Secure; SameSite=Strict; Path=/hermes-qa; Max-Age=0` });
    }
    if (pathname === '/hermes-qa/team/me') return json(res, 200, { userId: session.userId, reviewer: session.reviewer, csrf: session.csrf });
    if (pathname === '/hermes-qa/team/role') {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      if (typeof options.cleanEngineChat === 'function') return json(res, 200, { mode: 'clean-engine', role: { title: 'SQTL 答疑', version: '1', style: 'default', methods: [] }, canManage: false, records: [] });
      const contract = await roleProfileContract();
      if (!contract) return fail(res, 503, '岗位带教策略未配置。');
      const data = await store();
      const canManage = session.role === 'owner';
      const role = loadRoleProfile(data, session.userId, contract);
      role.methods.push(
        ...(role.preferences || []).map(preference => `答复格式偏好：${preference.topic}；适用条件：${preference.condition}；要求：${preference.behavior}；例外：${preference.exception}`),
        ...(role.workflows || []).map(workflow => `${workflow.topic}：${workflow.trigger.replace(/时+$/u, '')}时先查询本地资料库；命中后：${workflow.onHit}；未命中：${workflow.onMiss}；例外：${workflow.exception}`),
      );
      return json(res, 200, { role, canManage, records: listRoleRecords(data, session.userId, session.role, contract) });
    }
    const roleDecision = pathname.match(/^\/hermes-qa\/team\/role\/([A-Za-z0-9_-]+)\/(approve|revoke)$/u);
    if (roleDecision) {
      if (typeof options.cleanEngineChat === 'function') return fail(res, 404, '当前工作模式不支持写入岗位带教记录。');
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const contract = await roleProfileContract();
      if (!contract) return fail(res, 503, '岗位带教策略未配置。');
      const input = await body(req, 4096).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) return fail(res, 400, '审批请求必须为空对象。');
      const result = await transactStore(async currentData => {
        const actor = await freshActor(req, session.id);
        if (!actor) return { status: 'stale-session' };
        return decideRoleRecord(currentData, { id: roleDecision[1], decision: roleDecision[2], userId: actor.identity.userId, role: actor.identity.role, now: Date.now(), contract });
      });
      if (result.status === 'not-found') return fail(res, 404, '带教记录不存在。');
      if (result.status === 'forbidden') return fail(res, 403, '当前已验证身份无权审批或撤销此记录。');
      if (result.status === 'stale-session') return fail(res, 401, '飞书授权已撤销或身份已变化，请重新登录。');
      if (result.status === 'conflict') return fail(res, 409, '带教记录状态已变化，请刷新后重试。');
      return json(res, 200, { ok: true, status: result.status, version: String(result.record.version) });
    }
    if (pathname === '/hermes-qa/team/sessions') {
      if (req.method === 'GET') {
        const data = await store();
        return json(res, 200, { sessions: (data.users[session.userId]?.sessions || []).map(safeStoredSession) });
      }
      if (req.method !== 'POST') return fail(res, 405, '仅支持 GET 或 POST。');
      if (!originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const input = await body(req).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      const data = await store();
      const user = data.users[session.userId] ||= { sessions: [] };
      const item = { id: token(), title: '新会话', updatedAt: Date.now(), messages: [] };
      user.sessions.unshift(item);
      await persist();
      return json(res, 201, { session: item });
    }
    const sessionDelete = pathname.match(/^\/hermes-qa\/team\/sessions\/([A-Za-z0-9_-]+)$/u);
    if (sessionDelete && req.method === 'DELETE') {
      if (!originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const data = await store();
      const user = data.users[session.userId];
      const index = user?.sessions.findIndex(value => value.id === sessionDelete[1]) ?? -1;
      if (index < 0) return fail(res, 404, '会话不存在或不属于当前账号。');
      const removed = user.sessions.splice(index, 1)[0];
      const experience = data.experience[removed.id];
      if (experience) {
        experience.proposals = experience.proposals.filter(proposal => proposal.status !== 'pending');
        if (!experience.proposals.length) delete data.experience[removed.id];
      }
      await persist();
      return json(res, 200, { ok: true });
    }
    if (/^\/hermes-qa\/team\/(?:sessions\/[A-Za-z0-9_-]+\/attachments|attachments\/[A-Za-z0-9_-]+)$/u.test(pathname)) return fail(res, 404, '旧附件上传和读取接口已停用。');
    const sessionMatch = pathname.match(/^\/hermes-qa\/team\/sessions\/([A-Za-z0-9_-]+)(?:\/(chat|share))?$/u);
    if (sessionMatch) {
      const data = await store();
      const item = data.users[session.userId]?.sessions.find(value => value.id === sessionMatch[1]);
      if (!item) return fail(res, 404, '会话不存在或不属于当前账号。');
      if (!sessionMatch[2] && req.method === 'GET') return json(res, 200, { session: safeStoredSession(item) });
      if (!originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      if (sessionMatch[2] === 'chat') {
        if (req.method !== 'POST') return fail(res, 405, '仅支持 POST。');
        if (typeof options.cleanEngineChat !== 'function') return fail(res, 503, '云端模型接口未配置。');
        const input = await body(req).catch(error => ({ __error: error }));
        if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
        if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(res, 400, '请求格式无效。');
        const allowedInputKeys = new Set(['message', 'context', 'fileRefs']);
        if (Object.keys(input).some(key => !allowedInputKeys.has(key))) return fail(res, 400, '问题字段无效。');
        if (typeof input.message !== 'string' || !input.message.trim() || Buffer.byteLength(input.message, 'utf8') > maxContextBytes) return fail(res, 400, '问题格式无效或超出上限。');
        if (/\r?\n[ \t]*\[本次所选文件：/u.test(input.message)) return fail(res, 400, '旧附件拼接格式已停用，请将临时摘录放入 context。');
        if (input.context !== undefined && typeof input.context !== 'string') return fail(res, 400, '临时摘录格式无效。');
        const modelMessage = input.message;
        const context = input.context || '';
        if (Buffer.byteLength(context, 'utf8') > maxContextBytes) return fail(res, 413, '本次临时摘录超过 256 KiB 上限，请减少摘录后重试。');
        const fileRefs = input.fileRefs === undefined ? [] : safeFileRefs(input.fileRefs);
        if (fileRefs === null) return fail(res, 400, '文件关联格式无效。');
        return runCleanEngineChat(req, res, session, item, { message: modelMessage, context, fileRefs });
      }
      if (sessionMatch[2] === 'share') {
        if (req.method !== 'POST') return fail(res, 405, '仅支持 POST。');
        const input = await body(req).catch(error => ({ __error: error }));
        if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
        const data = await store();
        const experience = data.experience[item.id] ||= { ownerId: session.userId, proposals: [] };
        if (experience.ownerId !== session.userId) return fail(res, 403, '无权管理此经验。');
        if (typeof input.content !== 'string' || !input.content.trim()) return fail(res, 400, '经验内容不能为空。');
        const proposal = { id: token(), authorId: session.userId, sourceSessionId: item.id, content: input.content.slice(0, 4000), applicability: typeof input.applicability === 'string' ? input.applicability.slice(0, 1000) : '', version: 1, conflictStatus: 'pending-review', status: 'pending', createdAt: Date.now() };
        experience.proposals.push(proposal);
        await persist();
        return json(res, 201, { proposal });
      }
      return json(res, 200, { session: safeStoredSession(item) });
    }
    const learningDelete = pathname.match(/^\/hermes-qa\/team\/learning\/([A-Za-z0-9_-]+)$/u);
    if (learningDelete && req.method === 'DELETE') {
      if (!originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const user = (await store()).users[session.userId];
      const before = user?.learning?.length || 0;
      if (user) user.learning = (user.learning || []).filter(item => item.id !== learningDelete[1]);
      if (!user || user.learning.length === before) return fail(res, 404, '个人经验不存在。');
      await persist();
      return json(res, 200, { ok: true });
    }
    if (pathname === '/hermes-qa/team/learning') {
      const data = await store();
      if (req.method === 'GET') return json(res, 200, { items: data.users[session.userId]?.learning || [] });
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const input = await body(req).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (typeof input.content !== 'string' || !input.content.trim()) return fail(res, 400, '个人经验内容不能为空。');
      const user = data.users[session.userId] ||= { sessions: [], learning: [] };
      user.learning ||= [];
      const now = Date.now();
      const item = { id: token(), content: input.content, createdAt: now, updatedAt: now };
      user.learning.push(item);
      await persist();
      return json(res, 201, { item });
    }
    if (pathname === '/hermes-qa/team/experience/mine') {
      const data = await store();
      const items = Object.values(data.experience).filter(value => value.ownerId === session.userId).flatMap(value => value.proposals.map(proposal => ({ ...proposal })));
      return json(res, 200, { items });
    }
    if (pathname === '/hermes-qa/team/experience/pending') {
      if (!session.reviewer) return fail(res, 403, '只有指定审核人可以查看待审核经验。');
      const data = await store();
      const items = Object.values(data.experience).flatMap(value => value.proposals.filter(proposal => proposal.status === 'pending').map(proposal => ({ ...proposal })));
      return json(res, 200, { items });
    }
    if (pathname === '/hermes-qa/team/group-search') {
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      if (typeof auth.lookup !== 'function') return fail(res, 503, '指定群只读接口未配置。');
      const input = await body(req).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (typeof input.start !== 'string' || typeof input.end !== 'string') return fail(res, 400, '群查询时间范围无效。');
      const start = Date.parse(input.start);
      const end = Date.parse(input.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 31 * 24 * 60 * 60 * 1000) return fail(res, 400, '群查询须限定在31天内。');
      const result = await auth.lookup(session.authId, { start: new Date(start).toISOString(), end: new Date(end).toISOString() }).catch(() => null);
      if (result === null || result === undefined) return fail(res, 502, '指定群只读查询失败。');
      return json(res, 200, { result: typeof result === 'string' ? result.slice(0, 100000) : result });
    }
    if (pathname === '/hermes-qa/team/experience') {
      const data = await store();
      return json(res, 200, { items: Object.values(data.experience).flatMap(value => value.proposals.filter(proposal => proposal.status === 'approved').map(({ id, content, createdAt, revokedAt }) => ({ id, content, createdAt, revokedAt }))) });
    }
    const decision = pathname.match(/^\/hermes-qa\/team\/experience\/([A-Za-z0-9_-]+)\/(approve|revoke)$/u);
    if (decision) {
      if (!session.reviewer) return fail(res, 403, '只有指定审核人可以审批或撤销。');
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const data = await store();
      const match = Object.values(data.experience).flatMap(value => value.proposals).find(proposal => proposal.id === decision[1]);
      if (!match) return fail(res, 404, '经验不存在。');
      match.status = decision[2] === 'approve' ? 'approved' : 'revoked';
      match.reviewerId = session.userId;
      match.updatedAt = Date.now();
      if (match.status === 'approved') match.approvedAt = match.updatedAt;
      else match.revokedAt = match.updatedAt;
      await persist();
      return json(res, 200, { ok: true, status: match.status });
    }
    if (pathname === '/hermes-qa/relay/device-challenge') {
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const input = await body(req, 1024).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) return fail(res, 400, '设备挑战请求格式无效。');
      if (typeof options.relay?.beginDeviceBinding !== 'function') return fail(res, 503, '本机设备自动连接未配置。');
      const challenge = await options.relay.beginDeviceBinding({ userId: session.userId, sessionId: session.id });
      return challenge ? json(res, 200, challenge) : fail(res, 403, '当前电脑未在受信设备清单登记。');
    }
    if (pathname === '/hermes-qa/relay/device-bind') {
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const input = await body(req, 4096).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'challenge,signature' || typeof input.challenge !== 'string' || typeof input.signature !== 'string') return fail(res, 400, '设备证明格式无效。');
      if (typeof options.relay?.completeDeviceBinding !== 'function') return fail(res, 503, '本机设备自动连接未配置。');
      const bound = await options.relay.completeDeviceBinding({ userId: session.userId, sessionId: session.id, challenge: input.challenge, signature: input.signature });
      return bound ? json(res, 200, { paired: true }) : fail(res, 403, '本机设备证明未通过或已过期。');
    }
    if (pathname === '/hermes-qa/relay/browser-poll') {
      if (req.method !== 'POST' || !originMatches(req) || !equal(req.headers['x-csrf-token'], session.csrf)) return fail(res, 403, '请求校验失败。');
      const input = await body(req, 1024).catch(error => ({ __error: error }));
      if (input.__error) return fail(res, input.__error.status || 400, input.__error.message);
      if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).length) return fail(res, 400, '本机任务请求格式无效。');
      if (typeof options.relay?.browserPoll !== 'function') return fail(res, 503, '本机设备自动连接未配置。');
      const result = await options.relay.browserPoll({ userId: session.userId, sessionId: session.id, req, res });
      if (result === null) return true;
      return result.error ? fail(res, result.status, '本机设备已断开或绑定无效。') : json(res, 200, result);
    }
    if (pathname === '/hermes-qa/relay/status') {
      if (req.method !== 'GET') return fail(res, 405, '仅支持 GET。');
      if (typeof options.relay?.status !== 'function') return json(res, 200, { available: typeof options.relay?.relayHandler === 'function', paired: null });
      const status = await options.relay.status({ userId: session.userId, sessionId: session.id }).catch(() => null);
      return status ? json(res, 200, { available: true, ...status }) : fail(res, 502, '本机中转状态查询失败。');
    }
    if (pathname === '/hermes-qa/relay/pair') return fail(res, 410, '旧的手工配对接口已停用，请使用本机受信设备自动连接。');
    if (pathname.startsWith('/hermes-qa/relay/')) {
      if (!originMatches(req)) return fail(res, 403, '请求来源不匹配。');
      if (typeof options.relay?.relayHandler !== 'function') return fail(res, 503, '本机中转设备未配置。');
      return options.relay.relayHandler(req, res, pathname, { userId: session.userId, sessionId: session.id });
    }
    return fail(res, 404, '未找到工作台资源。');
  }
  return async (req, res, pathname) => {
    const route = typeof pathname === 'string' ? pathname : pathname?.pathname;
    if (typeof route !== 'string') return false;
    try {
      return await handle(req, res, route);
    } catch {
      if (!res.headersSent) return fail(res, 500, '工作台暂时无法处理请求。');
      if (!res.writableEnded) res.end();
      return true;
    }
  };
}
