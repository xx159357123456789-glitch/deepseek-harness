// 售前方案台 · 方案生成器（零依赖：node:zlib + node 自带 Buffer）
// docx = zip：解包（central directory 精确定位）→ 占位符替换 → 重打包（全部条目 deflateRaw）。
import zlib from 'node:zlib';

/* ---------- zip 解包 ---------- */
/* 解析 EOCD → central directory。按 CD 的尺寸/偏移取数据（不依赖 local header，
   规避数据描述符位）；跳过目录条目；保留 UTF-8 文件名标志。 */
export function parseZip(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const eocd = findEocd(b);
  const entryCount = eocd.readUInt16LE(10);
  let off = eocd.readUInt32LE(16);
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    if (b.readUInt32LE(off) !== 0x02014b50) {
      throw new Error(`central directory 签名不符 @${off}`);
    }
    const flags = b.readUInt16LE(off + 8);
    const method = b.readUInt16LE(off + 10);
    const time = b.readUInt16LE(off + 12);
    const date = b.readUInt16LE(off + 14);
    const crc = b.readUInt32LE(off + 16);
    const compressedSize = b.readUInt32LE(off + 20);
    const uncompressedSize = b.readUInt32LE(off + 24);
    const nameLen = b.readUInt16LE(off + 28);
    const extraLen = b.readUInt16LE(off + 30);
    const commentLen = b.readUInt16LE(off + 32);
    const externalAttrs = b.readUInt32LE(off + 38);
    const localOffset = b.readUInt32LE(off + 42);
    const name = b.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;

    // local header：用其自带的名称/扩展长度定位数据起点
    if (b.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`local header 签名不符 @${localOffset}`);
    }
    const localNameLen = b.readUInt16LE(localOffset + 26);
    const localExtraLen = b.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = b.subarray(dataStart, dataStart + compressedSize);

    const isDir =
      name.endsWith('/') ||
      (externalAttrs & 0x10) !== 0 ||
      (uncompressedSize === 0 && name.endsWith('/'));
    let data;
    if (isDir) {
      data = Buffer.alloc(0);
    } else if (method === 0) {
      data = Buffer.from(raw);
    } else if (method === 8) {
      data = zlib.inflateRawSync(raw);
    } else {
      throw new Error(`不支持的压缩方法 ${method}：${name}`);
    }

    entries.push({
      name,
      utf8Flag: !!(flags & 0x0800),
      time,
      date,
      externalAttrs,
      dir: isDir,
      data,
    });
  }
  return entries;
}

function findEocd(b) {
  // EOCD 最短 22 字节，注释最长 65535
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) return b.subarray(i, i + 22);
  }
  throw new Error('未找到 EOCD（不是 zip 或含过大注释）');
}

/* ---------- zip 重打包 ---------- */
/* 全部条目 deflateRaw 重写：local headers + central directory + EOCD。
   条目名 ASCII 时可不设 UTF-8 位；原始条目带 UTF-8 标志则保留。 */
export function buildZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    if (e.dir) continue; // 跳过目录条目
    const nameBuf = Buffer.from(e.name, 'utf8');
    const deflated = zlib.deflateRawSync(e.data, { level: 9 });
    const crc = zlib.crc32(e.data);
    const flags = e.utf8Flag ? 0x0800 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(e.time ?? 0, 10);
    local.writeUInt16LE(e.date ?? 0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // 无 local extra
    parts.push(local, nameBuf, deflated);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); // version made by（低字节）
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(e.time ?? 0, 12);
    cd.writeUInt16LE(e.date ?? 0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(deflated.length, 20);
    cd.writeUInt32LE(e.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra
    cd.writeUInt16LE(0, 32); // comment
    cd.writeUInt16LE(0, 34); // disk start
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(e.externalAttrs ?? 0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + deflated.length;
  }
  const cdStart = offset;
  const cdBuf = Buffer.concat(central);
  parts.push(cdBuf);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  const count = entries.filter((e) => !e.dir).length;
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);
  parts.push(eocd);
  return Buffer.concat(parts);
}

/* ---------- 占位符替换 ---------- */

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* 跨片段占位符合并 + 替换：
   扫描 <w:t…>text</w:t> 序列，按拼接文本定位占位符区间；
   占位符整体归入首个涉及的 w:t（保留其前缀，填入替换值或保留原标记），
   其余涉及的 w:t 移除对应部分（保留后缀）。resolve(marker) 返回非空串则替换，
   返回 null/undefined/空串则保留占位符原样（AI 项诚实原则）。 */
export function mergePlaceholdersInXml(xml, markerStrings, resolve) {
  const markers = (markerStrings || []).filter((m) => m && m.length).sort((a, b) => b.length - a.length);
  if (!markers.length) return xml;

  const segs = [];
  const re = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g;
  let m;
  while ((m = re.exec(xml))) {
    const openEnd = m.index + m[0].indexOf('>') + 1;
    const textStart = openEnd;
    const textEnd = m.index + m[0].length - '</w:t>'.length;
    segs.push({
      openTag: xml.slice(m.index, openEnd),
      textStart,
      textEnd,
      text: xml.slice(textStart, textEnd),
    });
  }
  if (!segs.length) return xml;

  // 拼接定位
  let cursor = 0;
  const spans = segs.map((s) => {
    const span = { start: cursor, end: cursor + s.text.length };
    cursor = span.end;
    return span;
  });
  const full = segs.map((s) => s.text).join('');

  // 左→右扫最长匹配
  const ranges = [];
  let pos = 0;
  while (pos < full.length) {
    let hit = null;
    for (const mk of markers) {
      if (full.startsWith(mk, pos)) {
        hit = mk;
        break;
      }
    }
    if (hit) {
      ranges.push({ start: pos, end: pos + hit.length, marker: hit });
      pos += hit.length;
    } else {
      pos++;
    }
  }
  if (!ranges.length) return xml;

  // 区间归属到片段：占位符整体归首个涉及片段（填值/保留标记），其余涉及片段移除对应部分
  const newTexts = segs.map((s) => s.text);
  let r = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = spans[i];
    let localPos = 0;
    let touched = false;
    let rebuilt = '';
    while (r < ranges.length && ranges[r].start < s.end) {
      const rg = ranges[r];
      const rangeStartInSeg = Math.max(rg.start - s.start, 0);
      const rangeEndInSeg = Math.min(rg.end, s.end) - s.start;
      if (rangeStartInSeg > localPos) {
        rebuilt += segs[i].text.slice(localPos, rangeStartInSeg); // 前缀
      }
      const rangeStartsHere = rg.start >= s.start;
      if (rangeStartsHere) {
        const value = resolve ? resolve(rg.marker) : null;
        rebuilt += typeof value === 'string' && value.length > 0 ? value : rg.marker;
      }
      // 非起始片段：该部分占位符字符直接移除
      localPos = rangeEndInSeg;
      touched = true;
      if (rg.end <= s.end) {
        r++; // 区间在本片段内结束
      } else {
        break; // 区间延伸到下一片段：保留 r，下个片段继续处理同一区间
      }
    }
    if (touched) {
      rebuilt += segs[i].text.slice(localPos); // 后缀
      newTexts[i] = rebuilt;
    }
    if (r >= ranges.length) break;
  }

  // 重建 xml：逐段只替换 <w:t>…</w:t> 的文本部分，
  // 开/闭标签与片段之间的 run/段落标记均由原始 xml 切片原样保留
  let result = '';
  let lastEnd = 0;
  segs.forEach((s, i) => {
    result += xml.slice(lastEnd, s.textStart) + newTexts[i];
    lastEnd = s.textEnd;
  });
  result += xml.slice(lastEnd);
  return result;
}

/* ---------- 迭代10/12：数据集可重复组与数据集信息行展开 ----------
   Phase A（迭代10，双疾病类）：单元段全文形如「训练集N：[疾病X训练集M]」（N/M 为序号）。
   组键 = 单元标记去掉尾序号（[疾病1训练集]）。values[组键] 为数组（表单(+)产生）；
   缺省回退 values[单元标记] 单值（旧路径兼容）。
   展开：数组滤空后按条数复制单元段——段内标签序号递增、标记逐条替换为值；
   空值诚实保留原标记（与 AI 项同一原则）。段落间非段内容原样保留。

   Phase B（迭代12 DS-FLEX-DATASET-001，普通数据集类）：[数据集] / [训练集N个] / [验证集N个]，
   组键剥掉数量词（[训练集]/[验证集]）。值优先级：values[组键]数组（表单(+)路径）
   > values[参数]数组 > values[参数]字符串（旧路径）。展开口径——模板里的数量只是建议值，
   条数由表单定：
   · 0/1 条不展开：1 条走占位替换（段内多印格子全部同值），与老用法逐字节一致；
   · ≥2 条展开「数据集信息行」。行判据：段含本类标记、不含双疾病类标记 / {{curly}} /
     其他登记参数标记，剥掉标记与括注（（…）/ 括号混配）后仅剩 ≤12 字短标签；
     散文句（如 limma 分析段）不展开，残留标记走占位层（1 条取首条、≥2 条顿号串联）。
   · 行数 R = max(各标记 ⌈条数/段内印格数⌉)；第 i 行 = 原段克隆，该标记按全局位置
     idx=(i-1)*印格数+出现序 取值，越界/未填格替换为单空格（建议格子只是建议值）；
     第 1 行内单值标记照常填入（等价老行为），其余行置空。 */
export function datasetParamGroup(param) {
  const s = String(param || '');
  // 拆分英文名语义（工单 2026-11-26）：命名数据集主标记自成一组（组键=标记本身）
  const named = s.match(/^\[(单细胞|转录组)数据集\]$/);
  if (named) return s;
  if (s === '[数据集]') return '[数据集]';
  const qty = s.match(/^\[(训练集|验证集)\s*\d+个\]$/);
  return qty ? `[${qty[1]}]` : null;
}

/* ---------- 数据集槽位重做（工单 item 37 · 2026-11-26） ----------
   业主定版：数据集行 = 整行拼装文本「编号（物种，组织，分组描述，测序类型）」，
   内联子字段占位符形态（[X·物种] 等）全库废除；计数键（[1个] 类）实为数据集槽位，
   已在模板层改为组主标记。生成口径：
   · 行源优先级：datasets[组键] 行文本数组（新契约，字符串）> values[组键] 数组（表单(+)）>
     values[标记原文] 字符串（旧路径）；条目对象兼容映射为 e.text ?? e.gse；
   · 组槽按行展开：N 行 N 条、一行一条、逐字使用行文本；
   · 0 行 → 槽位诚实保留绿标记；1 行 → 走占位替换层逐字填入（与老用法一致）；
   · 段落可展开判据改为「首标记前缀 ≤12 字」（修复：带「注意：…」尾注的验证集段
     曾被整段散文判据误杀 → N 行只出 1 行，业主截图 bug 的根因）。 */
const DS_MAIN_SRC = '(?:(?:单细胞|转录组))?数据集|(?:训练集|验证集)\\s*\\d+个|疾病\\d+(?:训练集|验证集)\\d+';

const NEW_DS_TOKEN_RE = new RegExp(`\\[(?:${DS_MAIN_SRC})\\]`, 'g');
const DUAL_DS_RE = /\[(?:疾病\d+)(?:训练集|验证集)\d+\]/;

/** 行源归一（纯函数）：datasets 条目（字符串或对象）→ 行文本数组。 */
function datasetRowsOf(ds, gk) {
  const arr = gk && ds ? ds[gk] : null;
  if (!Array.isArray(arr)) return null;
  return arr
    .map((e) => {
      if (e == null) return '';
      if (typeof e === 'string') return e.trim();
      if (typeof e === 'object') return String(e.text != null && e.text !== '' ? e.text : (e.gse == null ? '' : e.gse)).trim();
      return String(e).trim();
    })
    .filter((x) => x.length > 0);
}

/* Phase B：数据集组槽按行展开。返回 null = 该段不展开（占位替换老路）。 */
function expandDatasetInfoLine(pXml, plain, vals, meta, datasets) {
  NEW_DS_TOKEN_RE.lastIndex = 0;
  const tokensAll = [...plain.matchAll(NEW_DS_TOKEN_RE)];
  if (!tokensAll.length) return null;
  if (DUAL_DS_RE.test(plain)) return null; // Phase A 领地
  if (plain.includes('{{')) return null; // curly 混排不展开
  const t = meta || {};
  for (const mk of [...(t.userMarkers || []), ...(t.aiMarkers || [])]) {
    if (!datasetParamGroup(mk) && plain.includes(mk)) return null; // 混其他登记参数
  }
  // 槽位段判据（工单 item 37）：「标签冒号紧邻」——首标记前缀里最近一个冒号到标记
  // 之间 ≤12 字且无句读（。！？；），或前缀归一后 ≤6 字。修复两头：
  // · 「GEO数据集用作验证队列：[验证集 1个]（包含预后信息）注意：…」带尾注段 → 可展开
  //   （业主截图 bug 根因：旧整段标签判据把它误判散文 → N 行只出 1 行）；
  // · 「采用 limma 包对 [训练集 1个] 队列…」散文句（无冒号标签）→ 不展开（前缀 9 字
  //   曾漏过纯长度判据 → limma 句被复制）。
  const firstAt = tokensAll[0].index;
  const prefixRaw = plain.slice(0, firstAt);
  const norm = (x) => x.replace(/[（(][^（）()]*[)）]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  const lastColon = Math.max(prefixRaw.lastIndexOf('：'), prefixRaw.lastIndexOf(':'));
  let slotLike = false;
  if (lastColon >= 0) {
    const tail = norm(prefixRaw.slice(lastColon + 1));
    slotLike = tail.length <= 12 && !/[。！？；]/.test(tail);
  } else {
    slotLike = norm(prefixRaw).length <= 6;
  }
  if (!slotLike) return null;
  const ds = datasets && typeof datasets === 'object' && !Array.isArray(datasets) ? datasets : {};
  const tokens = [...new Set(tokensAll.map((x) => x[0]))];
  const groups = tokens.map((tok) => {
    const g = datasetParamGroup(tok);
    const rows = datasetRowsOf(ds, g);
    const arr = Array.isArray(vals[g]) ? vals[g] : Array.isArray(vals[tok]) ? vals[tok] : null;
    const s = typeof vals[tok] === 'string' ? vals[tok] : '';
    const strList = (arr || (s.trim() ? [s] : []))
      .map((x) => String(x == null ? '' : x).trim())
      .filter((x) => x.length > 0);
    const list = rows && rows.length ? rows : strList;
    return { tok, k: plain.split(tok).length - 1, list };
  });
  const rows = Math.max(1, ...groups.map((gr) => gr.list.length));
  if (rows <= 1) return null; // 0/1 条：不展开，老路零变化
  const NUL = '\u0000';
  let block = '';
  for (let i = 1; i <= rows; i++) {
    const seen = {};
    let rowXml = mergePlaceholdersInXml(pXml, tokens, (mk) => {
      const gr = groups.find((x) => x.tok === mk);
      if (!gr) return null;
      seen[mk] = (seen[mk] || 0) + 1;
      const idx = (i - 1) * gr.k + seen[mk] - 1;
      return idx < gr.list.length ? xmlEscape(gr.list[idx]) : NUL; // 该组行数不足 → 哨兵移除
    });
    rowXml = rowXml.replace(new RegExp(NUL, 'g'), '').replace(/  +/g, ' ');
    block += rowXml;
  }
  return block;
}

export function expandDatasetUnits(xml, vals, meta, datasets) {
  const v = vals || {};
  const ds = datasets && typeof datasets === 'object' && !Array.isArray(datasets) ? datasets : {};
  const strip = (s) => s.replace(/<[^>]+>/g, '');
  const re = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;
  /* Phase A 单元段（双疾病类）：全匹配「训练集N：[疾病N训练集M]」——子字段废除后
     恢复旧全匹配口径（迁移模板的子字段尾注已随模板手术删除）。 */
  const unitRe = /^\s*(训练集|验证集)(\d+)：(\[[^\[\]]+?\d+\])\s*$/;
  let m;
  let result = '';
  let last = 0;
  while ((m = re.exec(xml))) {
    const plain = strip(m[0]);
    const u = plain.match(unitRe);
    if (u && /^\[(疾病\d+)(训练集|验证集)\d+\]$/.test(u[3])) {
      const groupKey = u[3].replace(/\d+\]$/, ']');
      const rows = datasetRowsOf(ds, groupKey);
      const strings = (Array.isArray(v[groupKey]) ? v[groupKey] : [v[u[3]]])
        .map((x) => (typeof x === 'string' ? x.trim() : ''))
        .filter((x) => x.length > 0);
      const list = rows && rows.length ? rows : strings;
      if (list.length > 0) {
        let block = '';
        for (let i = 0; i < list.length; i++) {
          const idx = i + 1;
          block += mergePlaceholdersInXml(m[0], [u[3], `${u[1]}${u[2]}：`], (mk) => {
            if (mk === u[3]) return xmlEscape(list[i]);
            return `${u[1]}${idx}：`;
          });
        }
        result += xml.slice(last, m.index) + block;
        last = m.index + m[0].length;
      }
      continue; // 空数组：保留原标记（诚实原则，占位替换层不再有值）
    }
    const lineBlock = expandDatasetInfoLine(m[0], strip(m[0]), v, meta, datasets);
    if (lineBlock != null) {
      result += xml.slice(last, m.index) + lineBlock;
      last = m.index + m[0].length;
    }
  }
  return result + xml.slice(last);
}

/* ---------- 暴露标准件槽段替换（工单：MIMIC 双暴露下拉+标准件拼接） ----------
   exposureBlocks = { exposure1: { name, paras: ['<w:p>…</w:p>', …] }, exposure2: { … } }（可选）。
   在 word/document.xml 里找纯文本含 ⟦槽:暴露因素N⟧ 的段落，整段替换为标准件自带段落
   （指标名+公式+文献号一起，样式随件走——标准件 rawXml 自带完整 pPr/rPr）。
   审查语义：绿=未替换。因此：
   · 被替换槽段插入的段落一律剥掉 <w:highlight/>（标准件本身无高亮，此处为纵深防御）；
   · 剥离只发生在替换产出的段落里，其余任何段落（未替换槽段/亮点句标记片段）绝不触碰；
   · 未提供块或对应槽无块 → 该槽段落原样保留（绿色待审，诚实原则）。
   另剥 w14:paraId/textId（同一件选两个槽时避免重复 ID；Word 对重复 ID 会静默重排，剥掉更稳）。 */
const EXPOSURE_SLOT_MARKERS = {
  exposure1: '⟦槽:暴露因素1⟧',
  exposure2: '⟦槽:暴露因素2⟧',
};

function sanitizeBlockParaXml(s) {
  return String(s)
    .replace(/\sw14:(?:paraId|textId)="[^"]*"/g, '')
    .replace(/<w:highlight[^>]*\/>|<w:highlight[^>]*>[\s\S]*?<\/w:highlight>/g, '');
}

/* 生成产物最终消毒（验收打回 2026-11-23）：零绿色高亮残留。
   绿高亮在模板里是「待替换/待填」的审查信号；生成产物是定型交付物——
   无论绿藏在有字运行块、空运行块还是段落标记 rPr（pPr 内 rPr，Word 里会传染
   段末新键入的文字），一律剥离，杜绝「永不消失的绿」污染审计语义。
   模板文件本身不动（模板侧信号保留）；只剥 green 色值，其他高亮色不受影响。
   编辑器（WordCraft）保存只搬运输入文档已有的格式：生成产物零绿后，
   其编辑器衍生稿同样无绿可残留。 */
function stripGreenHighlight(xml) {
  return xml.replace(
    /<w:highlight[^>]*w:val="green"[^>]*\/>|<w:highlight[^>]*w:val="green"[^>]*>[\s\S]*?<\/w:highlight>/g,
    ''
  );
}

export function replaceExposureSlots(xml, exposureBlocks) {
  const b = exposureBlocks || {};
  const plan = [];
  for (const key of Object.keys(EXPOSURE_SLOT_MARKERS)) {
    const blk = b[key];
    const paras = blk && Array.isArray(blk.paras)
      ? blk.paras.map((p) => (p && typeof p === 'string' && p.trim() ? sanitizeBlockParaXml(p) : '')).filter(Boolean)
      : [];
    if (paras.length) plan.push({ marker: EXPOSURE_SLOT_MARKERS[key], xml: paras.join('') });
  }
  if (!plan.length) return xml;
  const re = /<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g;
  let m;
  let result = '';
  let last = 0;
  while ((m = re.exec(xml))) {
    const plain = m[0].replace(/<[^>]+>/g, '');
    const hit = plan.find((p) => plain.includes(p.marker));
    if (hit) {
      result += xml.slice(last, m.index) + hit.xml;
      last = m.index + m[0].length;
    }
  }
  return result + xml.slice(last);
}

/* 生成成品 docx：对 word/document.xml 与 word 下的 header/footer 部件 xml 做占位符替换。
   marker 字符串：curlyVars → {{名称}}；userMarkers/aiMarkers → 原样（自带 []）。
   values 以参数名为键；必填项空值/AI 项空值均保留原标记（诚实原则）。
   迭代10：document 部件先做数据集可重复组展开，再做逐标记替换。
   迭代12：占位层取值对数据集类标记取组键数组归一（组键数组优先，回退参数名）——
   未展开段（0/1 条、混排/散文段）内残留标记：0 条诚实保留标记，1 条取首条等价填入
   （与单值逐字节一致），≥2 条以顿号串联填入（不丢条目）。
   数据集槽位重做（工单 item 37 · 2026-11-26）：第 5 参 datasets 可选——
   { 组键: [整行拼装文本数组] }（字符串；兼容条目对象取 e.text ?? e.gse）。
   行文本逐字使用、不拆字段；内联子字段机制已随模板手术废除。
   暴露标准件（工单：双暴露下拉）：第 4 参 exposureBlocks 可选；槽段整段替换在标记
   替换之后做（标准件文本永不进占位层匹配，杜绝公式/文献文本被误当标记）。 */
export function generateDocx(templateBuffer, meta, values, exposureBlocks, datasets) {
  const t = meta || {};
  const vals = values || {};
  const fillOf = (x) => {
    if (!Array.isArray(x)) return typeof x === 'string' ? x : undefined;
    const l = x.filter((y) => typeof y === 'string' && y.trim()).map((y) => y.trim());
    if (l.length === 0) return undefined;
    return l.length === 1 ? l[0] : l.join('、');
  };
  /* 数据集类标记：组键数组优先（表单(+)真实值），无组键回退参数名（旧字符串路径）；
     组键与参数名皆无时回退 datasets 行文本（datasets 直调路径）。 */
  const dsRowsIn = (gk) => {
    const arr = gk && datasets && typeof datasets === 'object' && !Array.isArray(datasets) ? datasets[gk] : null;
    if (!Array.isArray(arr)) return null;
    return arr
      .map((e) => {
        if (e == null) return '';
        if (typeof e === 'string') return e.trim();
        if (typeof e === 'object') return String(e.text != null && e.text !== '' ? e.text : (e.gse == null ? '' : e.gse)).trim();
        return String(e).trim();
      })
      .filter((x) => x.length > 0);
  };
  const datasetValOf = (m) => {
    const g = datasetParamGroup(m);
    const rows = dsRowsIn(g);
    if (rows && rows.length) return rows.length === 1 ? rows[0] : rows;
    if (g != null && vals[g] != null) return vals[g];
    if (vals[m] != null) return vals[m];
    return undefined;
  };
  const markerMap = new Map();
  for (const v of t.curlyVars || []) markerMap.set(`{{${v}}}`, fillOf(vals[v]));
  for (const m of t.userMarkers || []) markerMap.set(m, fillOf(datasetValOf(m)));
  for (const m of t.aiMarkers || []) markerMap.set(m, fillOf(datasetValOf(m)));

  const entries = parseZip(templateBuffer);
  const docPart = /^word\/(document|header[^/]*|footer[^/]*)\.xml$/;
  const out = entries.map((e) => {
    if (e.dir || !docPart.test(e.name)) return e;
    const xml = e.data.toString('utf8');
    const expanded = expandDatasetUnits(xml, vals, t, datasets);
    const replaced = mergePlaceholdersInXml(expanded, [...markerMap.keys()], (mk) => {
      const v = markerMap.get(mk);
      return typeof v === 'string' && v.length > 0 ? xmlEscape(v) : null;
    });
    // 槽段替换只在正文部件做（槽段不会出现在页眉/页脚）；
    // 最终消毒对所有正文部件生效：生成产物零绿（见 stripGreenHighlight 注释）
    let finalXml = replaced;
    if (e.name === 'word/document.xml') finalXml = replaceExposureSlots(finalXml, exposureBlocks);
    finalXml = stripGreenHighlight(finalXml);
    return { ...e, data: Buffer.from(finalXml, 'utf8') };
  });
  return buildZip(out);
}
