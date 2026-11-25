// 答疑引擎 · 流式生成（SSE 用，工单 2026-11-25）
// 五步：读方案 → 读反馈 → 识别批注提问 → 识别正文问题 → 生成 docx。
// 产物口径：批注提问 → 在原批注同一锚点追加「答复」批注（作者统一 xx）；
// 正文提问 → 紧接问题段下方插入蓝色段落（复用 docx-compose 的手术能力，零新依赖）。
// 事件经 onEvent 外抛：{type:'step'|'thought'}；done/error 由调用方（HTTP 层）负责。
// 200KB 截断口径与 local-bridge 同源：进 LLM 的正文超 200KB（UTF-8 字节）截断并注明。
import { openDocx, parseDocumentXml, parseCommentsXml } from './docx-parse.mjs';
import { segmentMechanical, segmentWithLlm } from './segment.mjs';
import { loadPairs } from './kb.mjs';
import { loadParadigms } from './paradigm.mjs';
import { answerableClusters } from './triage.mjs';
import { answerItems } from './index.mjs';
import { composeQaDocx } from './docx-compose.mjs';

/* 进 LLM 的正文上限（与 local-bridge MAX_READ_BYTES 同口径：200KB，UTF-8 字节）。 */
export const STREAM_MAX_TEXT_BYTES = 200 * 1024;

/* 批注答复统一作者名（工单口径：作者统一写 xx）。 */
export const STREAM_COMMENT_AUTHOR = 'xx';

/* UTF-8 字节口径截断（镜像 bridge.mjs truncateUtf8：整字符切，不劈开多字节）。 */
export function capTextUtf8(text, maxBytes = STREAM_MAX_TEXT_BYTES) {
  const s = String(text || '');
  const totalBytes = Buffer.byteLength(s, 'utf8');
  if (totalBytes <= maxBytes) return { content: s, bytes: totalBytes, truncated: false };
  let bytes = 0;
  let end = 0;
  for (const ch of s) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > maxBytes) break;
    bytes += b;
    end += ch.length;
  }
  return { content: s.slice(0, end), bytes, truncated: true };
}

/* 步骤清单（事件里的 name 与此一致）。 */
export const STREAM_STEPS = ['读方案', '读反馈', '识别批注', '识别正文问题', '生成docx'];

/* 拆条结果按来源分组：批注提问（source='comment'）与正文问题（其余来源）。 */
export function splitItemsBySource(items) {
  const commentItems = (items || []).filter((it) => it && it.source === 'comment');
  const bodyItems = (items || []).filter((it) => it && it.source !== 'comment');
  return { commentItems, bodyItems };
}

/* 判定表 → docx 手术 plan（工单口径按来源映射，不按作答出口映射）：
   批注提问 → 批注（锚在同一批注锚点段，作者 xx）；正文问题 → 蓝色答复段。 */
export function mapVerdictsToStreamPlan(verdicts) {
  return (verdicts || []).map((v) => ({
    anchorParaIndex: v.anchorParaIndex,
    kind: v.source === 'comment' ? 'comment' : 'answer',
    text: (v.exit === 'answered' ? v.answerText : v.commentText) || '',
  }));
}

function brief(text, n = 36) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/* 跑流式流水线。
   输入：planBuf/feedbackBuf（docx Buffer，必填）、llm（必填，HTTP 层已校验就绪）、
   kb（测试注入）、onEvent（事件回调）、shouldStop（暂停检查）。
   返回：{ verdicts, docx, annotationCount, bodyCount, answerCount, commentCount,
           documentXml, commentsXml, planChars, feedbackParas, truncated }。 */
export async function runQaStream({
  planBuf,
  feedbackBuf,
  llm,
  kb = {},
  onEvent = () => {},
  shouldStop,
} = {}) {
  const emit = (ev) => onEvent(ev);
  const stopped = () => {
    if (shouldStop && shouldStop()) throw new Error('生成已中止（客户端暂停）');
  };

  if (!planBuf) throw new Error('缺少方案 docx——请先完成自动识别');
  if (!feedbackBuf) throw new Error('缺少客户反馈 docx——请先完成自动识别');
  if (!llm) throw new Error('未配置 LLM——无法作答（不伪造答复）');

  // 步骤 1：读方案
  emit({ type: 'step', step: 1, name: STREAM_STEPS[0] });
  const ctx = openDocx(planBuf);
  const planParas = parseDocumentXml(ctx.documentXml).paragraphs.map((p) => p.text).filter((t) => t.trim());
  const planFull = planParas.join('\n');
  const planCap = capTextUtf8(planFull);
  const planContext =
    planCap.content.length > 12000 ? `${planCap.content.slice(0, 12000)}\n…（后文截断）` : planCap.content;
  emit({
    type: 'thought',
    text: `方案已读取：正文 ${planParas.length} 段、${planCap.bytes} 字节${planCap.truncated ? '（超 200KB 已按桥口径截断）' : ''}。`,
  });

  // 步骤 2：读反馈
  stopped();
  emit({ type: 'step', step: 2, name: STREAM_STEPS[1] });
  let fbCtx;
  try {
    fbCtx = openDocx(feedbackBuf);
  } catch (err) {
    throw new Error(`反馈 docx 解析失败：${err.message}`);
  }
  const paragraphs = parseDocumentXml(fbCtx.documentXml).paragraphs;
  const comments = parseCommentsXml(fbCtx.commentsXml);
  emit({
    type: 'thought',
    text: `反馈已读取：正文 ${paragraphs.length} 段、批注 ${comments.length} 条。`,
  });

  // 步骤 3：识别批注提问 N 处
  stopped();
  emit({ type: 'step', step: 3, name: STREAM_STEPS[2] });
  let items = segmentMechanical(paragraphs, comments);
  if (!items.length && llm) items = await segmentWithLlm(paragraphs, llm);
  const { commentItems, bodyItems } = splitItemsBySource(items);
  emit({
    type: 'thought',
    text:
      `识别批注提问 ${commentItems.length} 处` +
      (commentItems.length ? `：${commentItems.map((it) => `「${brief(it.text)}」`).join('、')}` : '（反馈里没有批注提问）'),
  });

  // 步骤 4：识别正文问题 M 处
  stopped();
  emit({ type: 'step', step: 4, name: STREAM_STEPS[3] });
  emit({
    type: 'thought',
    text:
      `识别正文问题 ${bodyItems.length} 处` +
      (bodyItems.length ? `：${bodyItems.map((it) => `「${brief(it.text)}」`).join('、')}` : '（正文里没有问句特征的问题）'),
  });
  if (commentItems.length + bodyItems.length === 0) {
    throw new Error('未识别到任何批注提问或正文问题——没有可答疑的内容（不硬编、不猜）');
  }

  // 步骤 5：生成 docx（逐条分诊作答 → 按来源映射 → docx 手术）
  stopped();
  emit({ type: 'step', step: 5, name: STREAM_STEPS[4] });
  const pairs = kb.pairs !== undefined ? kb.pairs : loadPairs();
  const paradigms = kb.paradigms !== undefined ? kb.paradigms : loadParadigms();
  const taxonomy = kb.taxonomy || answerableClusters();
  const ordered = [...commentItems, ...bodyItems];
  const verdicts = await answerItems({
    items: ordered,
    taxonomy,
    llm,
    pairs,
    paradigms,
    planContext,
    onVerdict: (v) => {
      emit({
        type: 'thought',
        text:
          `第 ${v.seq} 条（${v.source === 'comment' ? '批注' : '正文'}）「${brief(v.question)}」：` +
          (v.exit === 'answered' ? `已作答（${v.cluster}）` : `按转办口径处理（${v.reason || v.cluster}）`),
      });
    },
    shouldStop: stopped,
  });

  const plan = mapVerdictsToStreamPlan(verdicts);
  const composed = composeQaDocx(fbCtx, plan, { author: STREAM_COMMENT_AUTHOR });
  return {
    verdicts,
    docx: composed.docx,
    annotationCount: commentItems.length,
    bodyCount: bodyItems.length,
    answerCount: composed.answerCount,
    commentCount: composed.commentCount,
    documentXml: composed.documentXml,
    commentsXml: composed.commentsXml,
    planChars: planCap.bytes,
    feedbackParas: paragraphs.length,
    truncated: planCap.truncated,
    commentAuthor: STREAM_COMMENT_AUTHOR,
  };
}
