import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
/**
 * Model access for the interpretation step. The repository's existing
 * configuration is reused: provider base URLs and `apiKeyEnv` names come from
 * the web profile's `cordis.patch.yml` rows, and the key itself resolves
 * through the credentials capability's own store (`~/.dsh/.credentials.yaml`
 * refs) when the environment variable is not exported to this process.
 *
 * A missing key is a structured missing-credential failure — the pipeline
 * never fabricates an interpretation.
 */

export interface KbModelConfig {
  /** OpenAI-compatible chat-completions base URL. */
  readonly baseUrl: string
  readonly model: string
  /** Environment variable name holding the API key. */
  readonly apiKeyEnv: string
}

/** The profile's wired providers (mirror of cordis.patch.yml, no secrets here). */
export const KB_MODEL_PROVIDERS: Record<string, KbModelConfig> = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKeyEnv: 'DEEPSEEK_API_KEY' },
  'zai-coding-cn': { baseUrl: 'https://open.bigmodel.cn/api/coding/paas/v4', model: 'glm-5.3', apiKeyEnv: 'ZAI_CODING_CN_API_KEY' },
  zai: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash', apiKeyEnv: 'ZAI_API_KEY' },
}

export type KbModelResult<T> =
  | { readonly ok: true; readonly value: T; readonly usage: KbTokenUsage }
  | { readonly ok: false; readonly stage: 'missing-key' | 'model-failed'; readonly note: string }

export interface KbTokenUsage {
  readonly promptTokens: number | null
  readonly completionTokens: number | null
  readonly totalTokens: number | null
}

/** Resolve the API key: env first, then the credentials store refs. */
export function resolveApiKey(apiKeyEnv: string, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string | null {
  const fromEnv = env[apiKeyEnv]
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv
  const credentialsFile = join(home, '.dsh', '.credentials.yaml')
  if (!existsSync(credentialsFile)) return null
  try {
    const text = readFileSync(credentialsFile, 'utf8')
    // The refs block maps env-var names to secret values. A line scan keyed on
    // `<name>:` is deliberate: it avoids regex-escaping the name and keeps the
    // credentials file's stable two-space shape the only assumption.
    const refsIndex = text.indexOf('\nrefs:')
    if (refsIndex === -1) return null
    const namePrefix = `${apiKeyEnv}:`
    for (const line of text.slice(refsIndex).split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed.startsWith(namePrefix)) continue
      const value = trimmed.slice(namePrefix.length).trim()
      const unquoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith('\'') && value.endsWith('\''))
        ? value.slice(1, -1)
        : value
      return unquoted === '' ? null : unquoted
    }
    return null
  } catch {
    return null
  }
}

/** True when the provider is one this module knows how to call. */
export function isKnownProvider(name: string): boolean {
  return name in KB_MODEL_PROVIDERS
}

/**
 * Ask the model for a briefing over fenced content. The request/response
 * exchange is injected (`fetcher`) so tests never touch the network; `parse`
 * turns the model's markdown into the structured record the pipeline stores.
 */
export async function complete(
  config: KbModelConfig,
  systemRules: string,
  userRequest: string,
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<KbModelResult<string>> {
  const key = resolveApiKey(config.apiKeyEnv)
  if (key === null) {
    return { ok: false, stage: 'missing-key', note: `缺少 API key（${config.apiKeyEnv}）：环境变量与 ~/.dsh/.credentials.yaml refs 均未提供；不编造解读` }
  }
  let response: Response
  try {
    response = await fetcher(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: systemRules },
          { role: 'user', content: userRequest },
        ],
        stream: false,
      }),
    })
  } catch (error) {
    return { ok: false, stage: 'model-failed', note: String(error instanceof Error ? error.message : error) }
  }
  if (!response.ok) {
    return { ok: false, stage: 'model-failed', note: `model HTTP ${response.status}: ${(await response.text()).slice(0, 300)}` }
  }
  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  }
  const content = payload.choices?.[0]?.message?.content
  if (content === undefined || content === '') {
    return { ok: false, stage: 'model-failed', note: 'model returned empty content' }
  }
  const usage = payload.usage ?? {}
  return {
    ok: true,
    value: content,
    usage: {
      promptTokens: usage.prompt_tokens ?? null,
      completionTokens: usage.completion_tokens ?? null,
      totalTokens: usage.total_tokens ?? null,
    },
  }
}

export interface KbBriefing {
  readonly whatItIs: string
  readonly mechanism: string
  readonly uses: string
  readonly limits: string
  readonly claims: Array<{ claim: string; locator: string }>
  readonly coverageNote: string
}

/**
 * Parse the model's markdown briefing. Sections that the model skipped parse
 * as empty strings — the pipeline stores what came back, it does not invent
 * missing sections.
 */
export function parseBriefing(markdown: string): KbBriefing {
  const sections = new Map<string, string>()
  let currentHeader: string | null = null
  const currentLines: string[] = []
  const claims: Array<{ claim: string; locator: string }> = []
  let inClaims = false
  let coverageNote = ''

  const flush = () => {
    if (currentHeader !== null) sections.set(currentHeader, currentLines.join('\n').trim())
  }
  for (const line of markdown.split(/\r?\n/)) {
    const headerMatch = /^##\s+(.*)$/.exec(line)
    if (headerMatch !== null) {
      flush()
      currentLines.length = 0
      currentHeader = (headerMatch[1] ?? '').trim()
      inClaims = currentHeader === '关键主张与出处'
      continue
    }
    if (inClaims) {
      const claimMatch = /^-\s+(.+?)\s+——\s+出处：(.+)$/.exec(line.trim())
      if (claimMatch !== null) claims.push({ claim: (claimMatch[1] ?? '').trim(), locator: (claimMatch[2] ?? '').trim() })
    }
    currentLines.push(line)
  }
  flush()

  const coverageIndex = markdown.indexOf('## 覆盖说明')
  if (coverageIndex !== -1) {
    coverageNote = markdown.slice(coverageIndex + '## 覆盖说明'.length).replace(/^#+\s*/m, '').trim()
  }
  return {
    whatItIs: sections.get('是什么') ?? '',
    mechanism: sections.get('关键机制') ?? '',
    uses: sections.get('实际用途') ?? '',
    limits: sections.get('局限与适用条件') ?? '',
    claims,
    coverageNote,
  }
}
