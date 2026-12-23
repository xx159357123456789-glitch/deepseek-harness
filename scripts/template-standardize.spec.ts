/**
 * Specs for the template standardization engine: the GSFM golden sample drives
 * the green path (six gates, placeholder counts, equivalence proof), three bad
 * mappings drive the interception path (nonzero exit, named gate, no output
 * file), and synthetic docx bytes pin the replacement kernel's run-splitting
 * and self-referential behavior.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import {
  compileBracketPatterns,
  loadDictionary,
  paragraphTexts,
  readDocumentXml,
  standardizeDocxBytes,
  tagSequence,
  type TemplateMapping,
} from './template-standardize.ts'

const fixturePath = resolve(import.meta.dirname, 'fixtures/template-standardize/gsfm-raw.docx')
const cliPath = resolve(import.meta.dirname, 'template-standardize.ts')
const dictionaryPath = resolve(import.meta.dirname, 'template-vars.json')
const dictionary = loadDictionary(dictionaryPath)

/** The GSFM golden mapping: dataset-context rules first, then specific-to-general.
 * Rewritten on the raw original (2026-10-08): the "GEO数据集：" line is a bare
 * section label and stays untouched; requirement-tag slot names carry the data
 * requirement, roles stay in the document's own label lines. */
const gsfmMapping: TemplateMapping[] = [
  { find: '训练集：GSExxx（人）', replace: '训练集：{{GEO-转录组-人}}', expected: 1 },
  { find: 'GSExxx（训练集）', replace: '{{GEO-转录组-人}}（训练集）', expected: 1 },
  { find: '和GSExxx（验证集）', replace: '和{{GEO-转录组-人}}（验证集）', expected: 1 },
  { find: '验证集：（如有', replace: '验证集：{{GEO-转录组-人}}（如有', expected: 1 },
  { find: '特发性肺纤维化', replace: '{{疾病}}', expected: 7 },
  { find: '{{疾病}}（）', replace: '{{疾病}}（{{疾病_英文}}）', expected: 1 },
  { find: '基质硬度', replace: '{{表型}}', expected: 6 },
  { find: '硬度-免疫-纤维化', replace: '{{表型}}-免疫-{{核心病理}}', expected: 1 },
  { find: '纤维化、炎症反应及免疫调控机制', replace: '{{核心机制}}', expected: 1 },
]

/** The placeholder counts the standardized GSFM document must carry. */
const expectedGsfmCounts: Record<string, number> = {
  '{{疾病}}': 7,
  '{{疾病_英文}}': 1,
  '{{表型}}': 7,
  '{{GEO-转录组-人}}': 4,
  '{{核心病理}}': 1,
  '{{核心机制}}': 1,
}

let workDir: string | undefined

/** Lazily create the suite's temp directory and return a path inside it. */
function workPath(name: string): string {
  workDir ??= mkdtempSync(join(tmpdir(), 'template-standardize-spec-'))
  return join(workDir, name)
}

afterEach(() => {
  if (workDir !== undefined) {
    rmSync(workDir, { recursive: true, force: true })
    workDir = undefined
  }
})

/**
 * Run the engine CLI in a child process.
 * @param args - Arguments after the script name.
 * @returns Exit status with captured stdout/stderr.
 */
function runCli(args: string[]): { status: number; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, ['--import', 'tsx/esm', cliPath, ...args], { encoding: 'utf8' })
  return { status: run.status ?? -1, stdout: run.stdout, stderr: run.stderr }
}

/**
 * Build a minimal in-memory docx whose body holds one plain run per paragraph.
 * @param paragraphs - Visible text per paragraph.
 * @returns The docx bytes.
 */
async function miniDocx(paragraphs: string[]): Promise<Buffer> {
  return miniDocxRuns(paragraphs.map(text => [text]))
}

/**
 * Build a minimal in-memory docx with explicit per-paragraph run splits, so a
 * find phrase can be scattered across several `<w:t>` runs.
 * @param paragraphs - Visible text per run, per paragraph.
 * @returns The docx bytes.
 */
async function miniDocxRuns(paragraphs: string[][]): Promise<Buffer> {
  const zip = new JSZip()
  const body = paragraphs
    .map(runs => `<w:p><w:r><w:t xml:space="preserve">${runs.join('</w:t></w:r><w:r><w:t xml:space="preserve">')}</w:t></w:r></w:p>`)
    .join('')
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  )
  const options: JSZip.JSZipGeneratorOptions<'nodebuffer'> = { type: 'nodebuffer' }
  return zip.generateAsync(options)
}

describe('GSFM 金样例（正路径）', () => {
  it('六门全绿，占位符计数与非空段数符合口径', async () => {
    const result = await standardizeDocxBytes({ docxBytes: readFileSync(fixturePath), mapping: gsfmMapping, dictionary })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    const counts = Object.fromEntries(result.placeholderCounts.map(entry => [entry.token, entry.count]))
    expect(counts).toEqual(expectedGsfmCounts)
    expect(result.nonEmptyParagraphs).toEqual({ original: 54, output: 54 })
  })

  it('G1 结构：w:t 之外的标签序列零变化', async () => {
    const bytes = readFileSync(fixturePath)
    const originalXml = await readDocumentXml(bytes)
    const result = await standardizeDocxBytes({ docxBytes: bytes, mapping: gsfmMapping, dictionary })
    expect(result.ok).toBe(true)
    expect(tagSequence(result.documentXml).join('\n')).toBe(tagSequence(originalXml).join('\n'))
  })

  it('run 拆分：夹具的「硬度-免疫-纤维化」在 raw XML 中不连续，引擎仍命中', async () => {
    const originalXml = await readDocumentXml(readFileSync(fixturePath))
    // The phrase is split across <w:t> runs in the raw bytes — the trap that
    // motivates the run-aware algorithm.
    expect(originalXml.includes('硬度-免疫-纤维化')).toBe(false)
    const result = await standardizeDocxBytes({ docxBytes: readFileSync(fixturePath), mapping: gsfmMapping, dictionary })
    const flat = paragraphTexts(result.documentXml).join('\n')
    expect(flat).toContain('{{表型}}-免疫-{{核心病理}}')
    expect(flat).not.toContain('硬度-免疫-纤维化')
  })

  it('G5 等价性：剥离槽位后逐字节相等（AC-2）', async () => {
    const result = await standardizeDocxBytes({ docxBytes: readFileSync(fixturePath), mapping: gsfmMapping, dictionary })
    expect(result.equivalence.originalStripped.length).toBeGreaterThan(0)
    expect(result.equivalence.originalStripped).toBe(result.equivalence.outputStripped)
  })

  it('交付链路：apply 经 CLI 写产出 docx + 审计报告', { timeout: 120_000 }, async () => {
    const mappingPath = workPath('gsfm-mapping.json')
    writeFileSync(mappingPath, JSON.stringify(gsfmMapping, null, 2))
    const outPath = workPath('gsfm-standardized.docx')
    const run = runCli(['apply', '--docx', fixturePath, '--mapping', mappingPath, '--out', outPath])
    expect(run.stderr).toBe('')
    expect(run.status).toBe(0)
    const reportPath = outPath.replace(/\.docx$/i, '.audit.md')
    expect(existsSync(outPath)).toBe(true)
    expect(existsSync(reportPath)).toBe(true)
    const outXml = await readDocumentXml(readFileSync(outPath))
    const counts = paragraphTexts(outXml).join('\n')
    for (const [token, count] of Object.entries(expectedGsfmCounts)) {
      expect(counts.split(token).length - 1, token).toBe(count)
    }
    const report = readFileSync(reportPath, 'utf8')
    expect(report).toContain('六道门')
    expect(report).toContain('{{疾病}} | 7')
  })
})

describe('坏映射三连（门真的拦，AC-3）', () => {
  it('词典外变量 → G3 点名 + 待入典提示，不写产出', { timeout: 120_000 }, async () => {
    const result = await standardizeDocxBytes({
      docxBytes: readFileSync(fixturePath),
      mapping: [{ find: '特发性肺纤维化', replace: '{{靶点基因}}', expected: 7 }],
      dictionary,
    })
    expect(result.ok).toBe(false)
    expect(result.errors.some(error => error.gate === 'G3' && error.message.includes('{{靶点基因}}'))).toBe(true)

    const mappingPath = workPath('bad-external.json')
    const outPath = workPath('bad-external.docx')
    writeFileSync(mappingPath, JSON.stringify([{ find: '特发性肺纤维化', replace: '{{靶点基因}}', expected: 7 }]))
    const run = runCli(['apply', '--docx', fixturePath, '--mapping', mappingPath, '--out', outPath])
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('G3')
    expect(run.stderr).toContain('{{靶点基因}}')
    expect(run.stderr).toContain('待入典')
    expect(existsSync(outPath)).toBe(false)
  })

  it('expected 故意填错 → G6 点名 actual ≠ expected，不写产出', { timeout: 120_000 }, async () => {
    const result = await standardizeDocxBytes({
      docxBytes: readFileSync(fixturePath),
      mapping: [{ find: '特发性肺纤维化', replace: '{{疾病}}', expected: 999 }],
      dictionary,
    })
    expect(result.ok).toBe(false)
    expect(result.errors.some(error => error.gate === 'G6' && error.message.includes('999'))).toBe(true)

    const mappingPath = workPath('bad-expected.json')
    const outPath = workPath('bad-expected.docx')
    writeFileSync(mappingPath, JSON.stringify([{ find: '特发性肺纤维化', replace: '{{疾病}}', expected: 999 }]))
    const run = runCli(['apply', '--docx', fixturePath, '--mapping', mappingPath, '--out', outPath])
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('G6')
    expect(run.stderr).toContain('expected 999')
    expect(existsSync(outPath)).toBe(false)
  })

  it('find 在文档中不存在 → G6 命中 0，不写产出', { timeout: 120_000 }, async () => {
    const result = await standardizeDocxBytes({
      docxBytes: readFileSync(fixturePath),
      mapping: [{ find: '不存在的槽位文本XYZ', replace: '{{疾病}}', expected: 1 }],
      dictionary,
    })
    expect(result.ok).toBe(false)
    expect(result.errors.some(error => error.gate === 'G6' && error.message.includes('实际命中 0'))).toBe(true)

    const mappingPath = workPath('bad-missing.json')
    const outPath = workPath('bad-missing.docx')
    writeFileSync(mappingPath, JSON.stringify([{ find: '不存在的槽位文本XYZ', replace: '{{疾病}}', expected: 1 }]))
    const run = runCli(['apply', '--docx', fixturePath, '--mapping', mappingPath, '--out', outPath])
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('G6')
    expect(existsSync(outPath)).toBe(false)
  })
})

describe('词典 v2 完整性', () => {
  it('curly 变量表非空且含规范词表必备变量', () => {
    expect(Object.keys(dictionary.curly).length).toBeGreaterThan(0)
    const required = [
      '疾病',
      '疾病_英文',
      '表型',
      '表型_英文',
      '数据集',
      '训练集数据集',
      '验证集数据集',
      'GEO-转录组-人',
      'GEO-单细胞-人',
      '核心病理',
      '核心机制',
      '暴露',
      '结局',
      '药物',
      '药物_英文',
      '毒物',
      '日期',
      '客户名',
      '研究对象',
    ]
    for (const name of required) {
      expect(dictionary.curly[name], `词典缺少变量 ${name}`).toBeDefined()
    }
  })

  it('bracket 模式可编译并正确判定样例标记', () => {
    const patterns = compileBracketPatterns(dictionary)
    expect(patterns.length).toBeGreaterThan(0)
    for (const token of ['[数据集]', '[训练集 3个]', '[验证集 12个]', '[2个]', '[英文名]', '[英文检索式]']) {
      expect(patterns.some(pattern => pattern.test(token)), token).toBe(true)
    }
    expect(patterns.some(pattern => pattern.test('[随便写]'))).toBe(false)
  })
})

describe('网药药物英文槽业务核对', () => {
  const source = ['药物：槲皮素（Quercetin）', '后续分析槲皮素靶点']
  const expected = ['药物：{{药物}}（{{药物_英文}}）', '后续分析{{药物}}靶点']

  it('词典只将药物英文变量分配给两类网药模板', () => {
    expect(dictionary.curly['药物_英文']?.appliesTo).toEqual(['网药-中药', '网药-化合物'])
    expect(dictionary.curly['英文名']?.appliesTo).toEqual(['FAERS数据库'])
    expect(dictionary.bracketMarkers.find(marker => marker.name === '[英文名]')?.meaning).toContain('疾病或表型')
  })

  it('药物与药物英文配对通过 G1–G6，后续引用只用药物变量', async () => {
    const result = await standardizeDocxBytes({
      docxBytes: await miniDocx(source),
      mapping: [
        { find: '槲皮素', replace: '{{药物}}', expected: 2 },
        { find: 'Quercetin', replace: '{{药物_英文}}', expected: 1 },
      ],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    expect(paragraphTexts(result.documentXml)).toEqual(expected)
    expect(Object.fromEntries(result.placeholderCounts.map(entry => [entry.token, entry.count]))).toEqual({ '{{药物}}': 2, '{{药物_英文}}': 1 })
  })

  for (const [wrongName, wrongMarker] of [
    ['FAERS 专用药物英文变量', '{{英文名}}'],
    ['疾病或表型英文标记', '[英文名]'],
  ] as const) {
    it(`${wrongName}虽可通过机械门，仍被网药业务对照拒绝`, async () => {
      const result = await standardizeDocxBytes({
        docxBytes: await miniDocx(source),
        mapping: [
          { find: '槲皮素', replace: '{{药物}}', expected: 2 },
          { find: 'Quercetin', replace: wrongMarker, expected: 1 },
        ],
        dictionary,
      })
      expect(result.errors).toEqual([])
      expect(result.ok).toBe(true)
      const actual = paragraphTexts(result.documentXml)
      const differences = Array.from({ length: Math.max(actual.length, expected.length) }, (_, index) => index)
        .filter(index => actual[index] !== expected[index])
      expect(differences).toEqual([0])
    })
  }
})

describe('产品固定等级与 FAERS 研究对象', () => {
  it('词典不提供工作量槽，也不把样本量或病例数引向该槽', () => {
    expect(dictionary.curly['工作量']).toBeUndefined()
    const raw = JSON.parse(readFileSync(dictionaryPath, 'utf8'))
    expect(JSON.stringify(raw.hints)).not.toContain('工作量')
  })

  it('固定 5+ 随产品骨架保留，疾病仍为客户变量', async () => {
    const result = await standardizeDocxBytes({
      docxBytes: await miniDocx(['胃癌 5+网药项目', '疾病：胃癌']),
      mapping: [{ find: '胃癌', replace: '{{疾病}}', expected: 2 }],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    expect(paragraphTexts(result.documentXml)).toEqual(['{{疾病}} 5+网药项目', '疾病：{{疾病}}'])
    expect(result.documentXml).not.toContain('{{工作量}}')
  })

  it('把固定 5+ 映射成工作量槽时 G3 拒绝', async () => {
    const result = await standardizeDocxBytes({
      docxBytes: await miniDocx(['胃癌 5+网药项目']),
      mapping: [{ find: '5+', replace: '{{工作量}}', expected: 1 }],
      dictionary,
    })
    expect(result.ok).toBe(false)
    expect(result.errors.some(error => error.gate === 'G3' && error.message.includes('{{工作量}}'))).toBe(true)
  })

  it('显式事件原值在下一逻辑行原位替换，标签与参考文献保留', async () => {
    const paragraphs = [
      '卡铂Carboplatin、贝伐珠单抗Bevacizumab不良反应：',
      '头晕参考文献：PMID：39482180',
      '使用报告比值比（ROR）评估不良反应与药物之间的关联。',
      '表2：不良反应与药物的关联。',
      '使用Weibull分布模型描述不良反应与药物之间的时间关系。',
      '图1：展示药物治疗后不良反应的时间-发生分析结果',
      '风险因素分析：使用逐步逻辑回归模型探索不良反应的风险因素。',
      '表4：药物治疗组不良反应的独立风险因素（逐步回归）。',
      '交集基因筛选：药物靶基因与不良事件相关基因的交集。',
      '表3：时间到发生分析的详细数据（中位时间、95% CI）。',
      '后文比较药物：卡铂与贝伐珠单抗。',
    ]
    expect(paragraphs.join('\n')).not.toContain('SOC')
    const zip = await JSZip.loadAsync(await miniDocx(paragraphs))
    const sourceXml = (await zip.file('word/document.xml')!.async('string'))
      .replace('头晕参考文献：', '头晕</w:t><w:br w:type="textWrapping"/><w:t>参考文献：')
    zip.file('word/document.xml', sourceXml)
    const result = await standardizeDocxBytes({
      docxBytes: await zip.generateAsync({ type: 'nodebuffer' }),
      mapping: [
        { find: '卡铂', replace: '{{药物1}}', expected: 2 },
        { find: 'Carboplatin', replace: '{{药物1英文名}}', expected: 1 },
        { find: '贝伐珠单抗', replace: '{{药物2}}', expected: 2 },
        { find: 'Bevacizumab', replace: '{{药物2英文名}}', expected: 1 },
        { find: '头晕', replace: '{{不良事件}}', expected: 1 },
        { find: '不良反应与药物', replace: '{{不良事件}}与药物', expected: 3 },
        { find: '不良反应的', replace: '{{不良事件}}的', expected: 3 },
        { find: '不良事件相关基因', replace: '{{不良事件}}相关基因', expected: 1 },
      ],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    const output = paragraphTexts(result.documentXml)
    expect(output).toEqual([
      '{{药物1}}{{药物1英文名}}、{{药物2}}{{药物2英文名}}不良反应：',
      '{{不良事件}}参考文献：PMID：39482180',
      '使用报告比值比（ROR）评估{{不良事件}}与药物之间的关联。',
      '表2：{{不良事件}}与药物的关联。',
      '使用Weibull分布模型描述{{不良事件}}与药物之间的时间关系。',
      '图1：展示药物治疗后{{不良事件}}的时间-发生分析结果',
      '风险因素分析：使用逐步逻辑回归模型探索{{不良事件}}的风险因素。',
      '表4：药物治疗组{{不良事件}}的独立风险因素（逐步回归）。',
      '交集基因筛选：药物靶基因与{{不良事件}}相关基因的交集。',
      paragraphs[9],
      '后文比较药物：{{药物1}}与{{药物2}}。',
    ])
    expect(result.documentXml).toContain('{{不良事件}}</w:t><w:br w:type="textWrapping"/><w:t>参考文献：')
    expect(result.placeholderCounts.find(entry => entry.token === '{{不良事件}}')?.count).toBe(8)
    expect(output.slice(1).join('\n')).not.toMatch(/药物[12]英文名/)
    expect(output.join('\n')).not.toContain('{{目标SOC}}')
  })

  it('事件词典说明把研究对象与后续 PT/SOC 范围调整分开', () => {
    const description = dictionary.curly['不良事件']?.description
    expect(description).toContain('实际研究的不良反应/事件')
    expect(description).toContain('后续方案调整')
    expect(description).toContain('不改变其研究对象身份')
    expect(description).not.toContain('目标SOC内分析')
    expect(dictionary.curly['目标SOC']).toBeDefined()
  })

  it('旧式事件标签插槽虽可六门绿，固定位置核对仍拒绝原值残留', async () => {
    const original = ['不良反应：', '头晕', '参考文献：PMID：39482180']
    const bad = await standardizeDocxBytes({
      docxBytes: await miniDocx(original),
      mapping: [{ find: '不良反应：', replace: '不良反应：{{不良事件}}', expected: 1 }],
      dictionary,
    })
    expect(bad.errors).toEqual([])
    const actual = paragraphTexts(bad.documentXml)
    expect(actual).toEqual(['不良反应：{{不良事件}}', '头晕', original[2]])
    const expected = ['不良反应：', '{{不良事件}}', original[2]]
    expect(actual).not.toEqual(expected)
    expect(actual[1]).toBe(original[1])
  })

  it('独立三行字段核对区分合法标签、原值残留和重复新增，不以相同字面盲拒', () => {
    const reference = '参考文献：PMID：39482180'
    const expected = ['不良反应：', '{{不良事件}}', reference]
    const candidates = [
      { lines: ['不良反应：', '{{不良事件}}', reference], pass: true },
      { lines: ['不良反应：{{不良事件}}', '不良反应', reference], pass: false },
      { lines: ['不良反应：{{不良事件}}', '{{不良事件}}', reference], pass: false },
    ]
    for (const candidate of candidates) {
      expect(candidate.lines.every((line, index) => line === expected[index])).toBe(candidate.pass)
    }
    expect(expected[0]).toBe('不良反应：')
  })

  it('真实形态合成片段的硬换行被原extract丢失，不可用跨换行长find消歧', async () => {
    const zip = new JSZip()
    const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>不良反应：</w:t></w:r></w:p><w:p><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>不良反应</w:t></w:r><w:r><w:br w:type="textWrapping"/></w:r><w:r><w:t>参考文献：PMID：39482180</w:t></w:r></w:p></w:body></w:document>'
    zip.file('word/document.xml', xml)
    expect(paragraphTexts(xml)).toEqual(['不良反应：', '不良反应参考文献：PMID：39482180'])
    const bad = await standardizeDocxBytes({
      docxBytes: await zip.generateAsync({ type: 'nodebuffer' }),
      mapping: [{ find: '不良反应参考文献：', replace: '{{不良事件}}参考文献：', expected: 1 }],
      dictionary,
    })
    expect(bad.errors).toEqual([])
    expect(tagSequence(bad.documentXml)).toEqual(tagSequence(xml))
    expect(bad.documentXml).toContain('{{不良事件}}参考文献：</w:t>')
    expect(bad.documentXml).not.toContain('{{不良事件}}</w:t>')
  })
})

describe('研究主题与相邻零宽返回书签', () => {
  it('研究主题独立于样本人群字段，不新增按字面研究对象替换的 hint', () => {
    expect(dictionary.version).toBe(2)
    expect(dictionary.curly['研究主题']?.description).toContain('疾病与技术')
    expect(dictionary.curly['研究主题']?.appliesTo).toContain('文献计量学')
    expect(dictionary.curly['研究对象']?.description).toBe('研究对象的样本来源/人群描述')
    const raw = JSON.parse(readFileSync(dictionaryPath, 'utf8'))
    expect(raw.hints.some((hint: { slot: string }) => hint.slot === '研究主题')).toBe(false)
  })

  it('复合主题及其引用共用主题槽，样本来源与固定标签不变', async () => {
    const result = await standardizeDocxBytes({
      docxBytes: await miniDocx(['糖尿病与机器学习文献研究', '图：糖尿病与机器学习趋势', '样本来源：外周血', '主题词', '数据库']),
      mapping: [{ find: '糖尿病与机器学习', replace: '{{研究主题}}', expected: 2 }],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(paragraphTexts(result.documentXml)).toEqual(['{{研究主题}}文献研究', '图：{{研究主题}}趋势', '样本来源：外周血', '主题词', '数据库'])
  })

  it('完整字段内相邻零宽 _GoBack 可归槽尾，保留节点属性、顺序与段落', async () => {
    const zip = await JSZip.loadAsync(await miniDocxRuns([['Alpha ', 'AND Beta'], ['数据库']]))
    const original = (await zip.file('word/document.xml')!.async('string')).replace('</w:r><w:r>', '</w:r><w:bookmarkStart w:id="7" w:name="_GoBack"/><w:bookmarkEnd w:id="7"/><w:r>')
    zip.file('word/document.xml', original)
    const result = await standardizeDocxBytes({
      docxBytes: await zip.generateAsync({ type: 'nodebuffer' }),
      mapping: [{ find: 'Alpha AND Beta', replace: '[英文检索式]', expected: 1 }],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(paragraphTexts(result.documentXml)).toEqual(['[英文检索式]', '数据库'])
    expect(tagSequence(result.documentXml)).toEqual(tagSequence(original))
    expect(result.documentXml).toContain('[英文检索式]</w:t></w:r><w:bookmarkStart w:id="7" w:name="_GoBack"/><w:bookmarkEnd w:id="7"/><w:r>')
  })

  it('内容书签、被引用返回书签及其他结构不因六门绿获准搬移', async () => {
    const structures = [
      '<w:bookmarkStart w:id="7" w:name="_GoBack"/><w:r><w:t>AND </w:t></w:r><w:bookmarkEnd w:id="7"/>',
      '<w:bookmarkStart w:id="7" w:name="Chapter"/><w:bookmarkEnd w:id="7"/>',
      '<w:commentRangeStart w:id="7"/><w:commentRangeEnd w:id="7"/>',
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>',
      '<w:hyperlink w:anchor="Target"><w:r><w:t></w:t></w:r></w:hyperlink>',
    ]
    const adjacentReturn = /^<w:bookmarkStart w:id="7" w:name="_GoBack"\/><w:bookmarkEnd w:id="7"\/>$/
    const returnMark = '<w:bookmarkStart w:id="7" w:name="_GoBack"/><w:bookmarkEnd w:id="7"/>'
    const cases = [
      { structure: returnMark, reference: '', permitted: true },
      ...structures.map(structure => ({ structure, reference: '', permitted: false })),
      ...[' REF _GoBack ', ' PAGEREF _GoBack ', ' HYPERLINK "_GoBack" ', '<w:hyperlink w:anchor="_GoBack"/>'].map(reference => ({ structure: returnMark, reference, permitted: false })),
    ]
    for (const sample of cases) {
      const permitted = adjacentReturn.test(sample.structure) && !/(?:REF|PAGEREF|HYPERLINK|w:anchor)[\s\S]*_GoBack/.test(sample.reference)
      expect(permitted).toBe(sample.permitted)
      const zip = await JSZip.loadAsync(await miniDocxRuns([['Alpha ', 'Beta']]))
      const xml = (await zip.file('word/document.xml')!.async('string')).replace('</w:r><w:r>', `</w:r>${sample.structure}<w:r>`)
      zip.file('word/document.xml', xml)
      const result = await standardizeDocxBytes({
        docxBytes: await zip.generateAsync({ type: 'nodebuffer' }),
        mapping: [{ find: 'Alpha ', replace: '[英文检索式]', expected: 1 }],
        dictionary,
      })
      expect(result.errors).toEqual([])
      expect(tagSequence(result.documentXml)).toEqual(tagSequence(xml))
      expect(result.ok && permitted).toBe(sample.permitted)
    }
  })
})

describe('固定数据库的文献计量业务核对（实际 DOCX，不是运行时守卫）', () => {
  const database = 'Web of Science Core Collection (WoSCC)'
  const query = 'Alpha AND Beta'
  const source = ['研究对象 3+文献计量学项目', '主题词', query, '数据库', database, '图：研究对象趋势；Top10；共被引分析']
  const expected = ['{{研究主题}} 3+文献计量学项目', '主题词', '[英文检索式]', '数据库', database, '图：{{研究主题}}趋势；Top10；共被引分析']
  const mapping: TemplateMapping[] = [
    { find: '研究对象', replace: '{{研究主题}}', expected: 2 },
    { find: query, replace: '[英文检索式]', expected: 1 },
  ]

  async function businessErrors(path: string, wanted: string[]): Promise<number[]> {
    const actual = paragraphTexts(await readDocumentXml(readFileSync(path)))
    return Array.from({ length: Math.max(actual.length, wanted.length) }, (_, index) => index)
      .filter(index => actual[index] !== wanted[index])
  }

  it('完整模板及两组仅填主题和检索式的 DOCX 均保留固定来源、标签和方法', async () => {
    const template = await standardizeDocxBytes({ docxBytes: await miniDocx(source), mapping, dictionary })
    expect(template.errors).toEqual([])
    const templatePath = workPath('fixed-template.docx')
    const zip = await JSZip.loadAsync(await miniDocx(source))
    zip.file('word/document.xml', template.documentXml)
    writeFileSync(templatePath, await zip.generateAsync({ type: 'nodebuffer' }))
    expect(await businessErrors(templatePath, expected)).toEqual([])
    for (const [topic, expression] of [
      ['心力衰竭与可穿戴设备', '("Heart Failure") AND ("Wearable Device*")'],
      ['肺癌与液体活检', '("Lung Cancer") AND ("Liquid Biopsy")'],
    ] as const) {
      const fill = await standardizeDocxBytes({
        docxBytes: readFileSync(templatePath),
        mapping: [{ find: '{{研究主题}}', replace: topic, expected: 2 }, { find: '[英文检索式]', replace: expression, expected: 1 }],
        dictionary,
      })
      expect(fill.errors).toEqual([])
      const out = workPath(topic + '.docx')
      zip.file('word/document.xml', fill.documentXml)
      writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
      expect(await businessErrors(out, expected.map(text => text.replaceAll('{{研究主题}}', topic).replace('[英文检索式]', expression)))).toEqual([])
    }
  })

  for (const sample of [
    { name: '固定 WoSCC 误改为数据集槽', rule: { find: database, replace: '{{数据集}}', expected: 1 }, paragraph: 4 },
    { name: '固定 WoSCC 换为其他库', rule: { find: database, replace: 'Scopus', expected: 1 }, paragraph: 4 },
    { name: '一处主题原值残留', rule: { find: '{{研究主题}} 3+', replace: '研究对象 3+', expected: 1 }, paragraph: 0 },
    { name: '主题词标签后重复检索定义', rule: { find: '主题词', replace: '主题词[英文检索式]', expected: 1 }, paragraph: 1 },
  ]) {
    it(sample.name + '即使六门绿，读取实际坏 DOCX 的业务核对仍拒绝', async () => {
      const good = await standardizeDocxBytes({ docxBytes: await miniDocx(source), mapping, dictionary })
      expect(good.errors).toEqual([])
      const zip = await JSZip.loadAsync(await miniDocx(source))
      zip.file('word/document.xml', good.documentXml)
      const bad = await standardizeDocxBytes({ docxBytes: await zip.generateAsync({ type: 'nodebuffer' }), mapping: [sample.rule], dictionary })
      expect(bad.errors).toEqual([])
      zip.file('word/document.xml', bad.documentXml)
      const path = workPath(sample.name + '.docx')
      writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
      expect(await businessErrors(path, expected)).toEqual([sample.paragraph])
    })
  }
})

describe('替换内核（合成 docx 单元）', () => {
  it('自引用替换安全：replace 含 find 时残留恰为命中数×携带数', async () => {
    const bytes = await miniDocx(['原文甲甲乙', '第二段'])
    const result = await standardizeDocxBytes({
      docxBytes: bytes,
      mapping: [{ find: '甲', replace: '甲{{疾病}}', expected: 2 }],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
    expect(paragraphTexts(result.documentXml).join('\n')).toBe('原文甲{{疾病}}甲{{疾病}}乙\n第二段')
  })

  it('跨 run 命中：find 分散在多个 w:t 中也能整体替换', async () => {
    const bytes = await miniDocxRuns([['特发性肺', '纤维化诊断']])
    const result = await standardizeDocxBytes({
      docxBytes: bytes,
      mapping: [{ find: '特发性肺纤维化', replace: '{{疾病}}', expected: 1 }],
      dictionary,
    })
    expect(result.errors).toEqual([])
    expect(paragraphTexts(result.documentXml).join('\n')).toBe('{{疾病}}诊断')
  })
})
