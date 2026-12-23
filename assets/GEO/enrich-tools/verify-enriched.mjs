// 验收 enriched 输出：行数一致 / 原行字段零改动 / 新列全覆盖 / 同集一致性
import { readFileSync } from 'node:fs';

const SRC = 'D:/sqtl/assets/GEO/curated-library.jsonl';
const OUT = 'D:/sqtl/assets/GEO/curated-library-enriched.jsonl';
const NEW_KEYS = ['standardDiseases', 'stdConfidence', 'stdNote'];

const src = readFileSync(SRC, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const out = readFileSync(OUT, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));

let bad = 0;
const fail = (msg) => { bad++; console.log('FAIL: ' + msg); };

if (src.length !== out.length) fail(`行数不一致 src=${src.length} out=${out.length}`);

const confValid = new Set(['high', 'low', 'skipped']);
let keyOrderOk = true;
for (let i = 0; i < Math.min(src.length, out.length); i++) {
  const a = src[i], b = out[i];
  if (a.gse !== b.gse) fail(`第${i + 1}行 gse 不一致 ${a.gse} vs ${b.gse}`);
  // 原 key 集合与值必须逐一相等（含 key 顺序：新增列只在末尾）
  const aKeys = Object.keys(a), bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length - NEW_KEYS.filter((k) => k in b).length) {
    fail(`第${i + 1}行 key 数异常`);
  }
  for (let k = 0; k < aKeys.length; k++) {
    if (aKeys[k] !== bKeys[k]) { keyOrderOk = false; fail(`第${i + 1}行 key 顺序变化：${aKeys[k]} vs ${bKeys[k]}`); }
    if (JSON.stringify(a[aKeys[k]]) !== JSON.stringify(b[aKeys[k]])) {
      fail(`第${i + 1}行原字段被改：${aKeys[k]}`);
    }
  }
  // 新列必须存在且合法
  if (!Array.isArray(b.standardDiseases)) fail(`第${i + 1}行 standardDiseases 非数组`);
  if (!confValid.has(b.stdConfidence)) fail(`第${i + 1}行 stdConfidence 非法：${b.stdConfidence}`);
  if (b.stdConfidence === 'high' && b.standardDiseases.length === 0) fail(`第${i + 1}行 high 但空数组`);
  if (b.stdConfidence !== 'high' && !('stdNote' in b)) fail(`第${i + 1}行非 high 缺 stdNote`);
}

// 同集一致性：diseases 相同 → 归一结果必须相同
const byKey = new Map();
out.forEach((b) => {
  const k = (b.diseases || []).join('␟');
  const sig = JSON.stringify([b.standardDiseases, b.stdConfidence]);
  if (byKey.has(k) && byKey.get(k) !== sig) fail(`同集不同结果：${b.gse}`);
  byKey.set(k, sig);
});

const counts = { high: 0, low: 0, skipped: 0 };
out.forEach((b) => counts[b.stdConfidence]++);

console.log(`行数 ${out.length}；high=${counts.high} low=${counts.low} skipped=${counts.skipped}；key顺序保持=${keyOrderOk}`);
console.log(bad === 0 ? 'VERIFY PASS（0 项失败）' : `VERIFY FAIL（${bad} 项失败）`);
process.exit(bad === 0 ? 0 : 1);
