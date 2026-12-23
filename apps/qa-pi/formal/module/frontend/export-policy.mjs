const customerHeadings = new Set(['【客户答复】', '【客户答复｜草稿】', '客户答复', '客户答复草稿', '客户答复草稿：', '客户答复草稿:']);
const internalHeading = /^(?:【[^】]*(?:内部|待核|备注|仅供内部|内部分析|对接分析|内部口径|方案人员|给方案人员)[^】]*】|内部[^。！？\n]{0,24}(?:[：:]|$)|(?:内部备注|内部分析|对接分析|内部口径|内部待核|内部说明|方案人员备注|给方案人员|仅供方案人员|仅供内部)(?:[：:].*)?)$/u;
const internalMarker = /(?:【[^】]*(?:内部|待核|备注|仅供内部|内部分析|对接分析|内部口径|方案人员|给方案人员)[^】]*】|内部备注|内部分析|对接分析|内部口径|内部待核|内部说明|方案人员备注|给方案人员|仅供方案人员|仅供内部|(?:^|\n)\s*内部[^。！？\n]{0,24}(?:[：:]|$))/mu;

export function customerExportText(item, mode) {
  if (!item || typeof item.content !== 'string') throw new TypeError('答复内容不可用，未生成文件。');
  if (!['clean-engine', 'legacy'].includes(mode)) throw new Error('工作台模式未确认，禁止导出。');
  if (item.roleLearning === true || item.roleLearningReceipt?.status === 'unconfirmed') throw new Error('未确认的岗位学习回执不可导出。');
  const text = item.content;
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');
  const label = line => line.trim().replace(/^#{1,6}\s*/u, '').replace(/^\*\*(.*?)\*\*\s*/u, '$1').replace(/^__(.*?)__\s*/u, '$1').trim();
  const customerIndexes = [];
  const internalIndexes = [];
  lines.forEach((line, index) => {
    const value = label(line);
    if (customerHeadings.has(value) || /^客户(?:稿|答复)(?:草稿)?(?:[（(][^）)]{1,24}[）)])?[：:]?$/u.test(value)) customerIndexes.push(index);
    if (internalHeading.test(value)) internalIndexes.push(index);
  });
  if (customerIndexes.length > 1) throw new Error('客户答复标题重复或有歧义，已禁止导出。');
  if (!customerIndexes.length) {
    if (mode === 'clean-engine') throw new Error('干净引擎答复必须包含唯一明确的客户答复标题，未导出。');
    if (internalIndexes.length || internalMarker.test(text)) throw new Error('答复含方案人员备注，但没有明确的客户答复边界，已禁止导出。');
    return text.trim();
  }
  const customerStart = customerIndexes[0];
  const internalEnd = internalIndexes.find(index => index > customerStart) ?? lines.length;
  let draft = lines.slice(customerStart + 1, internalEnd).join('\n').trim();
  const note = internalMarker.exec(draft);
  if (note) draft = draft.slice(0, note.index).trim();
  draft = draft.replace(/(?:\*\*|__|`)+\s*$/u, '').trim();
  if (!draft) throw new Error('客户答复为空，未生成文件。');
  return draft;
}
