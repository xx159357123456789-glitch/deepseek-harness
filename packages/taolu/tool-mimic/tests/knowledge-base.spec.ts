/**
 * Knowledge-base behavior: in-place reads with SHA-256 provenance, the bounded
 * ICD disease-name list, and stable failures for missing, malformed, or
 * over-bound files.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readKnowledgeBaseSnapshot, type KnowledgeBaseReadPolicy } from '../src/knowledge-base.ts'
import { TaoluMimicError } from '../src/errors.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** @returns a fresh fixture directory and the policy pointing at its contents. */
async function fixture(options?: {
  icd?: string
  templates?: Array<{ name: string; body: string }>
}): Promise<KnowledgeBaseReadPolicy> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mimic-kb-'))
  roots.push(root)
  const templateDir = join(root, 'sql')
  await mkdir(templateDir)
  await writeFile(join(root, 'icd_codes.json'), options?.icd ?? JSON.stringify([
    {
      disease_name: '肺癌 (Lung Cancer)',
      icd_codes: [{ code: '162.9', counts: 0 }, { code: 'C56', counts: 0 }],
    },
    {
      disease_name: '脓毒症 (Sepsis)',
      icd_codes: [{ code: '995.91', counts: 0 }],
    },
  ]))
  const templates = options?.templates ?? [
    { name: 'first_icu.sql', body: 'SELECT 1;\n' },
    { name: 'first_hosp.sql', body: 'SELECT 2;\n' },
  ]
  for (const template of templates) await writeFile(join(templateDir, template.name), template.body)
  return {
    icdCodesPath: join(root, 'icd_codes.json'),
    sqlTemplateDir: templateDir,
    maxIcdCodesBytes: 1024 * 1024,
    maxIcdDiseaseNames: 10,
    maxSqlTemplateFiles: 8,
    maxSqlTemplateBytes: 1024 * 1024,
  }
}

describe('readKnowledgeBaseSnapshot', () => {
  it('hashes the files it saw, with the empty-file vector as ground truth', async () => {
    const policy = await fixture({ templates: [{ name: 'a.sql', body: '' }] })
    const snapshot = await readKnowledgeBaseSnapshot(policy)
    const empty = snapshot.entries.find(entry => entry.name === 'a.sql')
    expect(empty).toMatchObject({
      kind: 'sql_template',
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      bytes: 0,
    })
    expect(snapshot.entries[0]).toMatchObject({ kind: 'icd_codes', name: 'icd_codes.json' })
    expect(snapshot.entries.filter(entry => entry.kind === 'sql_template')).toHaveLength(1)
  })

  it('reports the bounded disease names and the total code entries', async () => {
    const snapshot = await readKnowledgeBaseSnapshot(await fixture())
    expect(snapshot.icdDiseaseNames).toEqual(['肺癌 (Lung Cancer)', '脓毒症 (Sepsis)'])
    expect(snapshot.icdDiseaseNamesTruncated).toBe(false)
    expect(snapshot.icdCodeEntryCount).toBe(3)
  })

  it('accepts bare-integer codes, the no-dot ICD-9 form the deployed list carries', async () => {
    const snapshot = await readKnowledgeBaseSnapshot(await fixture({
      icd: JSON.stringify([
        { disease_name: '脓毒症 (Sepsis)', icd_codes: [{ code: 99591, counts: 0 }, { code: 'A41.9' }] },
      ]),
    }))
    expect(snapshot.icdDiseaseNames).toEqual(['脓毒症 (Sepsis)'])
    expect(snapshot.icdCodeEntryCount).toBe(2)
  })

  it('truncates disease names past the bound and says so', async () => {
    const policy = await fixture()
    const snapshot = await readKnowledgeBaseSnapshot({ ...policy, maxIcdDiseaseNames: 1 })
    expect(snapshot.icdDiseaseNames).toEqual(['肺癌 (Lung Cancer)'])
    expect(snapshot.icdDiseaseNamesTruncated).toBe(true)
    expect(snapshot.icdCodeEntryCount).toBe(3)
  })

  it('sorts SQL templates by name and refuses directories above the file bound', async () => {
    const policy = await fixture({ templates: [
      { name: 'b.sql', body: '2' },
      { name: 'a.sql', body: '1' },
      { name: 'notes.txt', body: 'not a template' },
    ] })
    const snapshot = await readKnowledgeBaseSnapshot(policy)
    expect(snapshot.entries.filter(entry => entry.kind === 'sql_template').map(entry => entry.name)).toEqual(['a.sql', 'b.sql'])

    const many = await fixture({ templates: Array.from({ length: 9 }, (_, index) => ({ name: `t${String(index)}.sql`, body: 'x' })) })
    try {
      await readKnowledgeBaseSnapshot(many)
      expect.unreachable('a directory above the template bound must fail loudly')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('SOURCE_OVER_BOUND')
    }
  })

  it('fails with KNOWLEDGE_BASE_UNAVAILABLE for a missing file or directory', async () => {
    const policy = await fixture()
    await expect(readKnowledgeBaseSnapshot({ ...policy, icdCodesPath: join(policy.icdCodesPath, 'absent.json') }))
      .rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })
    await expect(readKnowledgeBaseSnapshot({ ...policy, sqlTemplateDir: join(policy.sqlTemplateDir, 'absent') }))
      .rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })
  })

  it('fails on malformed JSON, a malformed disease entry, and files above their byte bound', async () => {
    const invalidJson = await fixture({ icd: '{not json' })
    await expect(readKnowledgeBaseSnapshot(invalidJson)).rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })

    const malformed = await fixture({ icd: JSON.stringify([{ disease_name: 'x' }]) })
    await expect(readKnowledgeBaseSnapshot(malformed)).rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })

    const oversized = await fixture({ icd: JSON.stringify({ padding: 'x'.repeat(64) }) })
    try {
      await readKnowledgeBaseSnapshot({ ...oversized, maxIcdCodesBytes: 16 })
      expect.unreachable('a file above its byte bound must fail loudly')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('SOURCE_OVER_BOUND')
    }
  })
})
