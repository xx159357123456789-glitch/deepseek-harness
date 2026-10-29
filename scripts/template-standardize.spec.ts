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
      '毒物',
      '工作量',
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
