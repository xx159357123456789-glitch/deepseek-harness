// 答疑引擎 · 拆条：把客户反馈（批注 + 修订插入 + 正文段落）合并编号成逐条问句。
// 机械拆条优先（标点/编号切分）；拆不出结构时交 LLM 语义拆条（llm 可注入）。

/* 一段文本按问句边界机械拆条：先按编号标记（1. / ① / （1）等）切，
   再按句末标点（。？！；换行）切，保留以问句特征结尾/开头的碎片。 */
export function splitByPunctuation(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  // 编号标记切分：1. / 1、 / ①-⑩ / （1） / (1)
  const numbered = raw.split(/(?<![0-9a-zA-Z])(?:(?=\d+[.、])|(?=[①②③④⑤⑥⑦⑧⑨⑩])|(?=[（(]\d+[）)]))/g);
  const units = numbered.length > 1 ? numbered : [raw];
  const out = [];
  for (const unit of units) {
    // 句末标点切分
    for (const piece of unit.split(/(?<=[。？！?!；;])/g)) {
      const t = piece.trim();
      if (t) out.push(t);
    }
  }
  return out.filter(Boolean);
}

const QUESTION_HINT =
  /[？?]|\b(?:能否|是否|可否|能不能|希望|建议|要求|换成|替换|疑问|疑问点|问题|担心|质疑|需要确认|请确认|为什么|为何|怎么|如何|哪些|多少|几个|几篇|何时|需要|可以|能不能给|帮忙)/;

/* 从一段落文本里挑出「像客户诉求」的碎片：含问句特征或编号开头的才保留。 */
export function looksLikeQuestion(piece) {
  const t = String(piece || '').trim();
  if (t.length < 4) return false;
  return QUESTION_HINT.test(t);
}

/* 机械拆条主入口：把 (批注文本 + 段落文本 + 插入文本) 合并成条目。
   输入 paragraphs：docx-parse 的段落列表；comments：comments.xml 列表。
   输出条目：{ seq, source, anchorParaIndexes, text, raw }。 */
export function segmentMechanical(paragraphs, comments) {
  const byId = new Map((comments || []).map((c) => [String(c.id), c]));
  const items = [];
  const pushItem = (source, anchors, text) => {
    const t = String(text || '').trim();
    if (!t) return;
    const last = items[items.length - 1];
    // 同一锚点、同源的相邻碎片合并为一条（避免一句话被切成数条噪音）
    if (last && last.source === source && last.text.endsWith(t)) return;
    items.push({ seq: items.length + 1, source, anchorParaIndexes: anchors, text: t, raw: t });
  };

  for (const p of paragraphs || []) {
    const body = p.text.trim();
    if (!body) continue;
    const anchors = [p.index];

    // ① 批注：批注全文 = 独立条目（客户点名意见，最优先）
    for (const cid of p.commentIds) {
      const c = byId.get(String(cid));
      if (c && c.text) pushItem('comment', anchors, c.text);
    }
    // ② 修订插入：把插入文本作为独立诉求片段（客户写进正文的新要求）
    const insText = (p.insertedRanges || [])
      .map(([a, b]) => p.text.slice(a, b).trim())
      .filter(Boolean)
      .join(' ');
    if (insText) pushItem('ins', anchors, insText);

    // ③ 正文段落：非插入的剩余正文里带问句特征才收（避免与②插入条目重复）
    let remainder = '';
    let lastPos = 0;
    for (const [a, b] of p.insertedRanges || []) {
      remainder += p.text.slice(lastPos, a);
      lastPos = b;
    }
    remainder += p.text.slice(lastPos);
    if (remainder.trim() && QUESTION_HINT.test(remainder)) {
      const pieces = splitByPunctuation(remainder).filter(looksLikeQuestion);
      if (pieces.length) pushItem('para', anchors, pieces.join(' '));
    }
  }
  // 重编号 + 相邻同源合并后修剪空项
  return items
    .filter((it) => it.text)
    .map((it, i) => ({ ...it, seq: i + 1 }));
}

/* 机械拆条一无所获时的 LLM 语义拆条。返回与 segmentMechanical 同构的条目。
   anchorParaIndexes：无法定位时回传全文锚（首段到最后一段）。 */
export async function segmentWithLlm(paragraphs, llm) {
  const fullText = (paragraphs || [])
    .map((p) => p.text)
    .filter((t) => t.trim())
    .join('\n');
  if (!fullText.trim()) return [];
  const content = await llm.chat(
    [
      {
        role: 'system',
        content:
          '你是方案答疑流水线的拆条器。把客户反馈全文拆成逐条独立诉求/问句。' +
          '只拆条、不改写、不答复。输出 JSON：{"items":[{"text":"问句原文"}]}，' +
          'text 保留客户原话（可去掉与诉求无关的寒暄）。',
      },
      { role: 'user', content: fullText.slice(0, 8000) },
    ],
    { json: true }
  );
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    const m = /\{[\s\S]*\}/.exec(content);
    if (!m) return [];
    parsed = JSON.parse(m[0]);
  }
  const items = Array.isArray(parsed && parsed.items) ? parsed.items : [];
  const anchors = [0, Math.max(0, (paragraphs || []).length - 1)];
  return items
    .map((it, i) => ({
      seq: i + 1,
      source: 'llm',
      anchorParaIndexes: anchors,
      text: String((it && it.text) || '').trim(),
      raw: String((it && it.text) || '').trim(),
    }))
    .filter((it) => it.text);
}
