// 答疑引擎 · LLM 调用（OpenAI 兼容 chat/completions，可注入替身）
// 密钥从 qa-engine/config.local.json 读取；不进代码、不进 git。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));

export class QaConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QaConfigError';
  }
}

/* 读密钥配置；读不到 → 抛 QaConfigError（前端据 message 提示「未配置密钥」）。 */
export function loadConfig(file) {
  const f = file || path.join(ENGINE_DIR, 'config.local.json');
  if (!existsSync(f)) {
    throw new QaConfigError('未配置密钥：缺少 qa-engine/config.local.json');
  }
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(f, 'utf8'));
  } catch (err) {
    throw new QaConfigError(`未配置密钥：config.local.json 解析失败（${err.message}）`);
  }
  if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) {
    throw new QaConfigError('未配置密钥：config.local.json 缺少 baseUrl/model/apiKey');
  }
  return cfg;
}

/* 构造默认 LLM 客户端：async chat(messages, { json }) → 助理回复字符串。
   json=true 时要求 response_format json_object 并做代码围栏剥离兜底。 */
export function createDefaultLlm(cfg, fetchImpl = globalThis.fetch) {
  return {
    async chat(messages, opts = {}) {
      const body = {
        model: cfg.model,
        messages,
        temperature: 0.3,
      };
      if (opts.json) body.response_format = { type: 'json_object' };
      const res = await fetchImpl(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`LLM 调用失败 HTTP ${res.status}：${text.slice(0, 300)}`);
      }
      const data = await res.json();
      const content =
        data && data.choices && data.choices[0] && data.choices[0].message
          ? data.choices[0].message.content
          : '';
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('LLM 返回空内容');
      }
      // 兜底：剥掉 ```json 围栏
      return content.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    },
  };
}

/* 便捷入口：默认配置 + 默认客户端（引擎的 llm 缺省值）。 */
export function defaultLlm() {
  return createDefaultLlm(loadConfig());
}
