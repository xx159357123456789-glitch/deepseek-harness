/* MIMIC 标准化模板 v3：结局段槽位 → 固定三行文案（研究重点/双暴露槽一字不动） */
import fs from 'node:fs';
import { parseZip, buildZip, mergePlaceholdersInXml } from './generate.mjs';

const SRC = 'D:/sqtl/assets/scheme/_staging/mimic-review/4+MIMIC回顾性研究-块化改造版.docx';
const DST = 'D:/sqtl/assets/scheme/_staging/mimic-review/4+MIMIC回顾性研究-块化改造版v3.docx';
const SLOT = '⟦槽:结局段⟧';
const FIXED = '主要结局：ICU死亡率（ICU mortality rate）\u0001次要结局：住院28天死亡率（28-day in-hospital mortality）';

const entries = parseZip(fs.readFileSync(SRC));
const docEntry = entries.find((e) => e.name === 'word/document.xml');
if (!docEntry) throw new Error('document.xml 不存在');
const xml = docEntry.data.toString('utf8');
if (!xml.includes(SLOT)) throw new Error('源文件中未找到槽位（可能被拆分运行，需 run 级处理）');

const merged = mergePlaceholdersInXml(xml, [SLOT], () => FIXED);
if (merged.includes(SLOT)) throw new Error('槽位替换失败');
if (!merged.includes('\u0001')) throw new Error('断行哨兵丢失');
const withBr = merged.split('\u0001').join('</w:t></w:r><w:r><w:br/><w:t xml:space="preserve">');
if (withBr === merged) throw new Error('断行未生效');

const out = entries.map((e) => (e.name === 'word/document.xml' ? { ...e, data: Buffer.from(withBr, 'utf8') } : e));
fs.writeFileSync(DST, buildZip(out));

/* 校验：重新解析 v3，核对四条断言 */
const re = parseZip(fs.readFileSync(DST));
const reXml = re.find((e) => e.name === 'word/document.xml').data.toString('utf8');
const rePlain = reXml.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
const asserts = [
  ['固定文案-主要结局', rePlain.includes('主要结局：ICU死亡率（ICUmortalityrate）')],
  ['固定文案-次要结局', rePlain.includes('次要结局：住院28天死亡率（28-dayin-hospitalmortality）')],
  ['结局段槽已消失', !rePlain.includes('槽:结局段')],
  ['其余三槽保留', (rePlain.match(/⟦/g) || []).length === 3 && rePlain.includes('槽:结局目标段') && rePlain.includes('槽:暴露因素1') && rePlain.includes('槽:暴露因素2')],
  ['协变量段仍在', rePlain.includes('协变量：包括人口统计学指标')],
  ['研究重点原文仍在', rePlain.includes('研究重点：⟦槽:结局目标段⟧限定特定时间窗')],
];
let fail = 0;
for (const [name, pass] of asserts) { console.log((pass ? '✓' : '✗'), name); if (!pass) fail++; }
if (fail) throw new Error(fail + ' 条断言未过');
console.log('v3 已生成:', DST, fs.statSync(DST).size + 'B');
