import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fetchModelKey, storeKey } from './local-service-key.ts'

/** Fake key literals only; never a real credential. */
const FAKE_KEY = 'fake-key-0123456789abcdef'

describe('fetchModelKey', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('requests DEEPSEEK_API_KEY by name and returns the answered name and key', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      urls.push(String(url))
      return new Response(JSON.stringify({ name: 'DEEPSEEK_API_KEY', key: FAKE_KEY }), { status: 200 })
    }))
    await expect(fetchModelKey('http://gateway.example')).resolves.toEqual({ name: 'DEEPSEEK_API_KEY', key: FAKE_KEY })
    // The bare endpoint keeps answering the retired Zhipu key for pre-switch
    // colleague packages, so the DeepSeek key must be asked for by name.
    expect(urls).toEqual(['http://gateway.example/api/model-key?name=DEEPSEEK_API_KEY'])
  })

  it('rejects 200 with empty key as KEY_INVALID', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ name: 'DEEPSEEK_API_KEY', key: '' }), { status: 200 })))
    await expect(fetchModelKey('http://gateway.example')).rejects.toMatchObject({ code: 'KEY_INVALID' })
  })

  it('rejects 200 without the answered key name as KEY_INVALID', async () => {
    // A pre-switch gateway answers `{key}` with no name; storing that under a
    // guessed ref could put the wrong credential under DEEPSEEK_API_KEY, so
    // the pull fails loud instead.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ key: FAKE_KEY }), { status: 200 })))
    await expect(fetchModelKey('http://gateway.example')).rejects.toMatchObject({ code: 'KEY_INVALID' })
  })

  it('rejects 503 KEY_NOT_CONFIGURED as KEY_NOT_CONFIGURED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: 'DEEPSEEK_API_KEY is not configured in gateway', code: 'KEY_NOT_CONFIGURED' }),
      { status: 503 },
    )))
    await expect(fetchModelKey('http://gateway.example')).rejects.toMatchObject({ code: 'KEY_NOT_CONFIGURED' })
  })

  it('rejects network failure as KEY_FETCH_FAILED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    await expect(fetchModelKey('http://gateway.example')).rejects.toMatchObject({ code: 'KEY_FETCH_FAILED' })
  })

  it('rejects bad JSON as KEY_BAD_RESPONSE', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 200 })))
    await expect(fetchModelKey('http://gateway.example')).rejects.toMatchObject({ code: 'KEY_BAD_RESPONSE' })
  })
})

describe('storeKey', () => {
  const withTempHome = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'local-service-key-'))
    return dir
  }

  afterEach(() => {
    // temp dirs removed per-test via returned dir; nothing global to clean
  })

  it('creates a minimal credentials file when absent', async () => {
    const home = withTempHome()
    try {
      await storeKey(home, 'DEEPSEEK_API_KEY', FAKE_KEY)
      const text = readFileSync(join(home, '.credentials.yaml'), 'utf8')
      expect(text).toContain('DEEPSEEK_API_KEY')
      expect(text).toContain(FAKE_KEY)
      expect(text).toContain('refs')
      // credentials-local refuses a document without the layout version at load.
      expect(text).toContain('version: 1')
    } finally { rmSync(home, { recursive: true, force: true }) }
  })

  it('updates an existing DEEPSEEK_API_KEY and preserves other refs keys', async () => {
    const home = withTempHome()
    try {
      const file = join(home, '.credentials.yaml')
      writeFileSync(file, 'refs:\n  OTHER_KEY: keep-me\n  DEEPSEEK_API_KEY: stale-fake-key\n', 'utf8')
      await storeKey(home, 'DEEPSEEK_API_KEY', FAKE_KEY)
      const text = readFileSync(file, 'utf8')
      expect(text).toContain('OTHER_KEY: keep-me')
      expect(text).toContain(FAKE_KEY)
      expect(text).not.toContain('stale-fake-key')
      // A pre-release flat file is migrated: the layout version is added.
      expect(text).toContain('version: 1')
    } finally { rmSync(home, { recursive: true, force: true }) }
  })

  it('keeps a pre-existing ZHIPU_API_KEY beside the stored DeepSeek key (dual-key transition)', async () => {
    const home = withTempHome()
    try {
      const file = join(home, '.credentials.yaml')
      writeFileSync(file, 'version: 1\nrefs:\n  ZHIPU_API_KEY: fake-zhipu-key\n', 'utf8')
      await storeKey(home, 'DEEPSEEK_API_KEY', FAKE_KEY)
      const text = readFileSync(file, 'utf8')
      // The retired Zhipu ref stays: the rollback route still reads it.
      expect(text).toContain('ZHIPU_API_KEY: fake-zhipu-key')
      expect(text).toContain('DEEPSEEK_API_KEY')
      expect(text).toContain(FAKE_KEY)
    } finally { rmSync(home, { recursive: true, force: true }) }
  })

  it('is byte-stable across repeated writes of the same input', async () => {
    const home = withTempHome()
    try {
      writeFileSync(join(home, '.credentials.yaml'), 'refs:\n  OTHER_KEY: keep-me\n', 'utf8')
      await storeKey(home, 'DEEPSEEK_API_KEY', FAKE_KEY)
      const first = readFileSync(join(home, '.credentials.yaml'))
      await storeKey(home, 'DEEPSEEK_API_KEY', FAKE_KEY)
      const second = readFileSync(join(home, '.credentials.yaml'))
      expect(second.equals(first)).toBe(true)
    } finally { rmSync(home, { recursive: true, force: true }) }
  })
})
