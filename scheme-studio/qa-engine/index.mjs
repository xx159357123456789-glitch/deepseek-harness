// 答疑引擎 · 流水线编排
// 反馈 docx → 解析 → 拆条（机械+LLM兜底）→ 分诊（铁律+细簇）→ 查库 → 范式作答 → docx 手术
// llm 可注入（测试用 mock）；kb/范式目录可覆盖（KB_WORK_DIR 环境变量）。
import { openDocx, extractPlanText, parseDocumentXml, parseCommentsXml } from './docx-parse.mjs';
import { segmentMechanical, segmentWithLlm } from './segment.mjs';
import { triageItem, answerableClusters } from './triage.mjs';
import { loadPairs, findRefs } from './kb.mjs';
import { loadParadigms, buildAnswerPrompt, buildDeferComment } from './paradigm.mjs';
import { composeQaDocx } from './docx-compose.mjs';
import { defaultLlm } from './llm.mjs';

/* 逐条作答主循环（供 runQaEngine 与流式生成共用）：
   分诊（铁律+细簇）→ 查库 → 范式作答 / 保守转办。
   - onVerdict(verdict)：每条判定产出即回调（流式进度用；缺省不回调）。
   - shouldStop()：返回 true 时中止剩余条目（客户端暂停用），抛错由调用方处理。
   输入 items：拆条条目（{seq,source,anchorParaIndexes,text}）。 */
export async function answerItems({
  items,
  taxonomy,
  llm,
  pairs,
  paradigms,
  planContext = '',
  supplementContext = '',
  onVerdict,
  shouldStop,
}) {
  const verdicts = [];
  for (const item of items) {
    if (shouldStop && shouldStop()) throw new Error('生成已中止（客户端暂停）');
    const tri = await triageItem(item, { taxonomy, llm });
    const refs = findRefs(item.text, tri.cluster, pairs);
    const anchor = item.anchorParaIndexes[0] ?? 0;
    if (tri.exit === 'defer') {
      verdicts.push({
        seq: item.seq,
        question: item.text,
        source: item.source,
        anchorParaIndex: anchor,
        exit: 'deferred',
        cluster: tri.cluster,
        reason: tri.reason,
        kbHits: refs.length,
        commentText: buildDeferComment({ item, cluster: tri.cluster, refs }),
        answerText: null,
      });
      if (onVerdict) onVerdict(verdicts[verdicts.length - 1]);
      continue;
    }
    const paradigmRec = paradigms instanceof Map ? paradigms.get(tri.cluster) : null;
    const messages = buildAnswerPrompt({
      item,
      cluster: tri.cluster,
      paradigmRec,
      refs,
      planContext,
      supplementContext,
    });
    let answerText;
    if (!llm) {
      // 无 LLM（未配置密钥/显式 null）：可答项也保守转办，不伪造答复
      verdicts.push({
        seq: item.seq,
        question: item.text,
        source: item.source,
        anchorParaIndex: anchor,
        exit: 'deferred',
        cluster: tri.cluster,
        reason: '未配置 LLM，保守转办',
        kbHits: refs.length,
        commentText: buildDeferComment({ item, cluster: tri.cluster, refs }),
        answerText: null,
      });
      if (onVerdict) onVerdict(verdicts[verdicts.length - 1]);
      continue;
    }
    try {
      answerText = await llm.chat(messages);
    } catch (err) {
      // 单条作答失败：诚实降级为转办，注明失败原因
      verdicts.push({
        seq: item.seq,
        question: item.text,
        source: item.source,
        anchorParaIndex: anchor,
        exit: 'deferred',
        cluster: tri.cluster,
        reason: `作答失败降级转办：${err.message}`,
        kbHits: refs.length,
        commentText: buildDeferComment({ item, cluster: tri.cluster, refs }),
        answerText: null,
      });
      if (onVerdict) onVerdict(verdicts[verdicts.length - 1]);
      continue;
    }
    verdicts.push({
      seq: item.seq,
      question: item.text,
      source: item.source,
      anchorParaIndex: anchor,
      exit: 'answered',
      cluster: tri.cluster,
      reason: tri.reason,
      kbHits: refs.length,
      kbRefs: refs,
      answerText: answerText.trim(),
      commentText: null,
    });
    if (onVerdict) onVerdict(verdicts[verdicts.length - 1]);
  }
  return verdicts;
}

/* 跑完整流水线。
   输入：
   - feedbackBuf：客户反馈 docx Buffer（必填）
   - planBuf：方案 docx Buffer（可选，作 LLM 上下文）
   - llm：{ chat(messages, opts) }（可选；缺省读 config.local.json 构建真实客户端）
   - kb：{ pairs, paradigms, taxonomy }（可选注入，测试用；缺省从 kbDir() 读）
   返回：{ verdicts, docx, answerCount, commentCount } */
export async function runQaEngine({
  feedbackBuf,
  planBuf,
  supplements = [],
  llm = defaultLlm(),
  kb = {},
} = {}) {
  if (!feedbackBuf) throw new Error('缺少客户反馈 docx');

  // 1. 解析
  const ctx = openDocx(feedbackBuf);
  const paragraphs = parseDocumentXml(ctx.documentXml).paragraphs;

  // 2. 拆条：机械优先，颗粒不足时 LLM 语义拆条兜底
  const comments = parseCommentsXml(ctx.commentsXml);
  let items = segmentMechanical(paragraphs, comments);
  if (!items.length && llm) items = await segmentWithLlm(paragraphs, llm);

  // 3-6. 逐条分诊 → 查库 → 作答/转办
  const pairs = kb.pairs !== undefined ? kb.pairs : loadPairs();
  const paradigms = kb.paradigms !== undefined ? kb.paradigms : loadParadigms();
  const taxonomy = kb.taxonomy || answerableClusters();
  const planContext = planBuf ? extractPlanText(planBuf) : '';

  // 补充材料：docx/txt/md 提取文字进入综合评估；pdf 本轮仅登记文件名（文本提取待接）
  let supplementContext = '';
  if (supplements.length) {
    const parts = [];
    for (const s of supplements) {
      const name = s.fileName || '未命名';
      if (/\.(txt|md)$/i.test(name)) {
        parts.push('【补充材料·' + name + '】\n' + s.buf.toString('utf8').slice(0, 2000));
      } else if (/\.docx$/i.test(name)) {
        try {
          const sc = openDocx(s.buf);
          const st = parseDocumentXml(sc.documentXml).paragraphs.filter(Boolean).join('\n');
          parts.push('【补充材料·' + name + '】\n' + st.slice(0, 2000));
        } catch { parts.push('【补充材料·' + name + '】（无法解析内容）'); }
      } else {
        parts.push('【补充材料·' + name + '】（PDF：本轮仅登记，未提取内容）');
      }
    }
    supplementContext = parts.join('\n\n').slice(0, 6000);
  }

  const verdicts = await answerItems({
    items,
    taxonomy,
    llm,
    pairs,
    paradigms,
    planContext,
    supplementContext,
  });

  // 7-8. docx 手术：答复段后插蓝字，转办挂真批注
  const plan = verdicts.map((v) => ({
    anchorParaIndex: v.anchorParaIndex,
    kind: v.exit === 'answered' ? 'answer' : 'comment',
    text: v.exit === 'answered' ? v.answerText : v.commentText,
  }));
  const composed = composeQaDocx(ctx, plan);

  return {
    verdicts,
    docx: composed.docx,
    answerCount: composed.answerCount,
    commentCount: composed.commentCount,
    documentXml: composed.documentXml,
    commentsXml: composed.commentsXml,
  };
}
