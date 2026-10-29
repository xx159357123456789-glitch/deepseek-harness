/**
 * The template-asset boundary: manifest parsing and semantic validation,
 * activation inspection (paths exist, sizes match), and the per-call template
 * read with its SHA-256 integrity proof.
 */

import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TaoluSchemeError } from '../src/errors.ts'
import {
  declaredSlots,
  findTemplateEntry,
  inspectSchemeAssets,
  loadManifest,
  parseManifest,
  readTemplateBytes,
  templatePath,
} from '../src/templates.ts'
import { buildDocx } from './fixtures/docx-writer.ts'
import { cleanupAssetRoots, manifestEntryFor, writeAssets } from './fixtures/assets.ts'

afterEach(cleanupAssetRoots)

describe('parseManifest', () => {
  it('accepts a valid manifest and rejects malformed shapes with MANIFEST_INVALID', () => {
    const entry = manifestEntryFor(Buffer.from('x'))
    expect(parseManifest([entry])).toHaveLength(1)
    for (const attempt of [
      () => parseManifest('nope'),
      () => parseManifest([]),
      () => parseManifest([{ ...entry, sha256: 'not-a-sha' }]),
      () => parseManifest([{ ...entry, bytes: -1 }]),
      () => parseManifest([{ ...entry, curlyVars: [] as string[], userMarkers: [] as string[], aiMarkers: [] as string[] }]),
    ]) {
      try {
        attempt()
        expect.unreachable()
      } catch (error: unknown) {
        expect(error).toBeInstanceOf(TaoluSchemeError)
        expect((error as TaoluSchemeError).code).toBe('MANIFEST_INVALID')
      }
    }
  })

  it('rejects duplicate ids and path-traversal fields', () => {
    const entry = manifestEntryFor(Buffer.from('x'))
    expect(() => {
      parseManifest([entry, entry])
    }).toThrow(/重复/)
    expect(() => {
      parseManifest([{ ...entry, relativePath: '../escape.docx' }])
    }).toThrow(/relativePath/)
    expect(() => {
      parseManifest([{ ...entry, relativePath: '/abs/path.docx' }])
    }).toThrow(/relativePath/)
    expect(() => {
      parseManifest([{ ...entry, fileName: 'a/b.docx' }])
    }).toThrow(/fileName/)
  })

  it('rejects colliding slot keys and markers that overlap one another', () => {
    const entry = manifestEntryFor(Buffer.from('x'))
    // A curly name carrying brackets collides with a bracket marker on the values map.
    expect(() => {
      parseManifest([{ ...entry, curlyVars: ['[数据集]'] }])
    }).toThrow(/槽名/)
    // A marker that is a substring of another makes sequential replacement order-dependent.
    expect(() => {
      parseManifest([{ ...entry, curlyVars: ['x'], userMarkers: [], aiMarkers: ['[见{{x}}]'] }])
    }).toThrow(/包含/)
    // Duplicate markers within one entry (AI side, where the values-key check does not see them).
    expect(() => {
      parseManifest([{ ...entry, curlyVars: [], userMarkers: [], aiMarkers: ['[英文名]', '[英文名]'] }])
    }).toThrow(/重复/)
    // Markers must be well-formed: curly names carry no braces, bracket markers are one `[…]` token.
    expect(() => {
      parseManifest([{ ...entry, curlyVars: ['病}'], userMarkers: [], aiMarkers: [] }])
    }).toThrow(/花括号/)
    expect(() => {
      parseManifest([{ ...entry, curlyVars: [], userMarkers: ['数据集'], aiMarkers: [] }])
    }).toThrow(/方括号/)
  })
})

describe('declaredSlots and findTemplateEntry', () => {
  it('maps curly names and user markers to values, ai markers to aiMaterials', () => {
    const entry = manifestEntryFor(Buffer.from('x'), {
      curlyVars: ['疾病', '表型'],
      userMarkers: ['[数据集]'],
      aiMarkers: ['[英文名]'],
    })
    expect(declaredSlots(entry)).toEqual([
      { slot: '疾病', marker: '{{疾病}}', source: 'values' },
      { slot: '表型', marker: '{{表型}}', source: 'values' },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' },
    ])
  })

  it('finds an entry by id and names the unknown id in TEMPLATE_UNKNOWN', () => {
    const entry = manifestEntryFor(Buffer.from('x'))
    expect(findTemplateEntry([entry], 'TEST/示例方案')).toBe(entry)
    try {
      findTemplateEntry([entry], '不存在/的模板')
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluSchemeError).code).toBe('TEMPLATE_UNKNOWN')
      expect((error as TaoluSchemeError).message).toContain('不存在/的模板')
    }
  })
})

describe('loadManifest', () => {
  it('loads a manifest from disk, tolerating a UTF-8 BOM', async () => {
    const { config, entry } = await writeAssets({ paragraphs: [['x{{研究对象}}y', '[数据集]', '[英文名]']] })
    expect(loadManifest(config.manifestPath)).toEqual([entry])
    await writeFile(config.manifestPath, `﻿${JSON.stringify([entry])}`)
    expect(loadManifest(config.manifestPath)).toEqual([entry])
  })

  it('fails MANIFEST_INVALID for a missing or unparsable manifest', async () => {
    const { config } = await writeAssets({ paragraphs: [['x']] })
    expect(() => {
      loadManifest(join(config.templatesDir, 'absent.json'))
    }).toThrow(TaoluSchemeError)
    await writeFile(config.manifestPath, '{ not json')
    expect(() => {
      loadManifest(config.manifestPath)
    }).toThrow(TaoluSchemeError)
  })
})

describe('inspectSchemeAssets', () => {
  it('passes a complete asset set and fails loud on each missing piece', async () => {
    const { config } = await writeAssets({ paragraphs: [['x{{研究对象}}y']] })
    expect(() => {
      inspectSchemeAssets(config)
    }).not.toThrow()

    expect(() => {
      inspectSchemeAssets({ ...config, templatesDir: join(config.templatesDir, 'absent') })
    }).toThrow(/templatesDir/)
    expect(() => {
      inspectSchemeAssets({ ...config, manifestPath: join(config.templatesDir, 'absent.json') })
    }).toThrow(TaoluSchemeError)
    expect(() => {
      inspectSchemeAssets({ ...config, outputDir: join(config.templatesDir, 'absent') })
    }).toThrow(/outputDir/)

    // A template file the manifest names but the directory does not hold is named.
    const broken = await writeAssets({ paragraphs: [['y']] }, {}, { omitFile: true })
    expect(() => {
      inspectSchemeAssets(broken.config)
    }).toThrow(/示例方案\.docx/)

    // A byte-size drift between manifest and file fails at activation.
    const drifted = await writeAssets({ paragraphs: [['z']] })
    await writeFile(join(drifted.config.templatesDir, 'TEST', '示例方案.docx'), await buildDocx({ paragraphs: [['changed changed changed']] }))
    expect(() => {
      inspectSchemeAssets(drifted.config)
    }).toThrow(/字节/)
  })
})

describe('readTemplateBytes', () => {
  it('returns the bytes when the SHA-256 matches and rejects drift', async () => {
    const { config, entry, bytes } = await writeAssets({ paragraphs: [['x{{研究对象}}y']] })
    expect(readTemplateBytes(config, entry)).toEqual(bytes)
    expect(templatePath(config, entry)).toBe(join(config.templatesDir, 'TEST', '示例方案.docx'))

    await writeFile(templatePath(config, entry), await buildDocx({ paragraphs: [['tampered tampered tampered']] }))
    try {
      readTemplateBytes(config, entry)
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluSchemeError).code).toBe('TEMPLATE_INTEGRITY')
    }
  })

  it('fails TEMPLATE_MISSING when the file disappears after activation', async () => {
    const { config, entry } = await writeAssets({ paragraphs: [['x']] })
    await rm(templatePath(config, entry))
    try {
      readTemplateBytes(config, entry)
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluSchemeError).code).toBe('TEMPLATE_MISSING')
    }
  })
})
