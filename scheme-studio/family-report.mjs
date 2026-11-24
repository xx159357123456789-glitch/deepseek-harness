/* 家族稳定性报告（生产线 P5，2026-11-19）：家族无关机制。
   输入任意 blocklib（收割产物 JSON 形状），产出：
   ① 程序一致性核验：疑点清单重跑必须与登记一致（同一输入两次跑结论不同 = 线不稳）
   ② 台账完整性：纠错必附理由；剥离必附明细
   ③ 来源覆盖图：每份来源文档贡献了哪些块
   ④ 稳定性 docx 报告（交付一律 docx 条款） */
import { lintSuspicious, makeReviewDocx } from './blockline.mjs';
import fs from 'node:fs';

export function familyReport(lib) {
  const problems = [];
  // 计数一律从数组自算，不信任登记字段（落盘 JSON 可能缺 count）
  const blocks = lib.blocks || [];
  const outcomes = lib.outcomes || [];
  const ledger = lib.transformLedger || [];
  const findings = lib.lintFindings || [];
  // ① 一致性：重跑疑点清单与登记逐字一致
  const rerun = lintSuspicious(blocks.flatMap((b) => b.paras.map((p) => ({ text: p.text, block: b.id }))));
  const consistent = JSON.stringify(rerun) === JSON.stringify(findings);
  if (!consistent) {
    problems.push(`疑点清单不一致：登记 ${findings.length} 条，重跑 ${rerun.length} 条（线不稳定或登记被手改）`);
  }
  // ② 台账完整性
  for (const t of ledger) {
    if (t.type === 'correct' && !t.reason) problems.push(`纠错缺理由：[${t.block}] ${t.from} → ${t.to}`);
    if ((t.type === 'stripPrefix' || t.type === 'stripLabel') && !t.detail) problems.push(`剥离缺明细：[${t.block}]`);
  }
  // ③ 来源覆盖
  const byDoc = {};
  for (const b of blocks) (byDoc[b.sourceDoc] = byDoc[b.sourceDoc] || []).push(b.id);
  // ④ 结构底线：块非空、登记齐全
  for (const b of blocks) {
    if (!b.paras || !b.paras.length) problems.push(`空块：${b.id}`);
    if (!b.id || !b.sourceDoc) problems.push('块缺 id/来源登记');
  }
  return { consistent, problems, byDoc, rerunLint: rerun, counts: { blocks: blocks.length, outcomes: outcomes.length, ledger: ledger.length, findings: findings.length } };
}

/* 稳定性报告 docx（四节：总览 / 替换点 / 台账 / 疑点与问题） */
export function writeFamilyReportDocx(lib, report, outPath, { familyName = '未知家族' } = {}) {
  const items = [
    { kind: 'h1', text: `家族稳定性报告 · ${familyName}` },
    { kind: 'note', text: `由家族稳定性工具自动生成（生产线 P5）。核验时间 ${new Date().toISOString().slice(0, 16).replace('T', ' ')}。` },
    { kind: 'h2', text: '一、总览' },
    { kind: 'li', text: `暴露标准件 ${report.counts.blocks} 件；结局选项 ${report.counts.outcomes} 个；变换台账 ${report.counts.ledger} 条（纠错 ${(lib.transformLedger || []).filter((t) => t.type === 'correct').length} 条）；疑点 ${report.counts.findings} 条。` },
    { kind: 'li', text: `程序一致性核验：${report.consistent ? '通过（疑点清单重跑与登记一致）' : '不通过——见第四节' }。` },
    { kind: 'h2', text: '二、替换点清单（表单将按此出格）' },
    { kind: 'li', text: `暴露因素 1 / 暴露因素 2（下拉互斥选 2）：${(lib.blocks || []).map((b) => b.inline).join('、')}` },
    { kind: 'li', text: `结局选项：${(lib.outcomes || []).map((o) => o.label).join('、') || '（本族无）'}` },
    { kind: 'h2', text: '三、来源覆盖与变换台账' },
    ...Object.entries(report.byDoc).map(([doc, ids]) => ({ kind: 'li', text: `${doc.slice(0, 40)} → ${ids.join('、')}` })),
    ...(lib.transformLedger || []).map((t) => ({ kind: 'li', text: `台账·[${t.block}] ${t.type === 'correct' ? `纠错 ${t.from} → ${t.to}（${t.reason}）` : t.type === 'stripPrefix' ? `编号剥离 ${t.detail || ''}` : `标签剥离 ${t.detail || ''}`}${t.noop ? '（空转）' : ''}` })),
    { kind: 'h2', text: '四、疑点清单与问题' },
    ...(lib.lintFindings || []).map((f) => ({ kind: 'li', text: `[${f.rule}] ${(f.line || '').slice(0, 50)}${f.vs ? ' ↔ ' + f.vs.slice(0, 36) : ''} —— ${f.detail}` })),
    ...(report.problems.length ? report.problems.map((p) => ({ kind: 'li', text: `⚠ 线问题：${p}` })) : [{ kind: 'li', text: '线问题：无' }]),
    { kind: 'h2', text: '五、边界' },
    { kind: 'li', text: '本报告由线自动产出，结论以登记台账为准；人工比对结论仅作交叉核验记录，不入报告正文。' },
  ];
  makeReviewDocx(items, outPath);
  return outPath;
}

/* 便捷入口：从磁盘读 blocklib JSON 出报告 */
export function reportFromBlocklibFile(blocklibPath, outPath, familyName) {
  const lib = JSON.parse(fs.readFileSync(blocklibPath, 'utf8'));
  const report = familyReport(lib);
  writeFamilyReportDocx(lib, report, outPath, { familyName });
  return report;
}
