import { createHash, randomBytes, timingSafeEqual as cryptoTimingSafeEqual } from 'node:crypto';

const APP_ID = 'cli_aa64762220f89d0d';
const GROUP_ID = 'oc_4dff92eb16989ecff8771dcd7d17425f';
const DEFAULT_API = 'https://open.feishu.cn/open-apis';
const DEFAULT_AUTHORIZE = 'https://open.feishu.cn/open-apis/authen/v1/authorize';
const STATE_COOKIE = 'hermes_feishu_state';
const REQUIRED_SCOPES = ['im:chat:readonly', 'im:message:readonly', 'im:message.group_msg:get_as_user'];
const AUTH_TTL_MS = 60 * 60 * 1000;
const STATE_TTL_MS = 5 * 60 * 1000;
const MAX_QUERY_DAYS = 31;
const ROLES = new Set(['owner', 'reviewer', 'employee']);

/**
 * Creates an in-memory Feishu OAuth adapter. Configuration is supplied by the host process and is never persisted by this module.
 * @param {FeishuAuthOptions} options
 * @returns {FeishuAuth}
 */
export function createFeishuAuth(options) {
  const config = readConfig(options);
  const states = new Map();
  const identities = new Map();
  const fetcher = options.fetch ?? globalThis.fetch;
  if (typeof fetcher !== 'function') throw new TypeError('FETCH_UNAVAILABLE');
  const now = options.now ?? Date.now;
  const random = options.randomBytes ?? randomBytes;
  const verifyIdentity = async (authId, signal) => {
    const record = getLiveRecord(identities, authId, now());
    try {
      const userInfo = await requestJson(fetcher, `${config.apiBaseUrl}/authen/v1/user_info`, {
        headers: { Authorization: `Bearer ${record.token}` }, cache: 'no-store', ...(signal ? { signal } : {})
      });
      if (userInfo.code !== 0 || userInfo.data?.open_id !== record.identity.userId || userInfo.data?.tenant_key !== config.tenantKey) throw authError('AUTH_REVOKED');
      await checkGroupAccess(fetcher, config.apiBaseUrl, record.token, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      identities.delete(authId);
      throw authError('AUTH_REVOKED');
    }
    return record;
  };

  return Object.freeze({
    start(req, res) {
      const state = random(32).toString('base64url');
      const browserBinding = random(32).toString('base64url');
      const expiresAt = now() + STATE_TTL_MS;
      for (const [key, record] of states) if (record.expiresAt <= now()) states.delete(key);
      states.set(state, { browserBindingHash: digest(browserBinding), expiresAt });
      const authorize = new URL(config.authorizeUrl);
      authorize.searchParams.set('app_id', APP_ID);
      authorize.searchParams.set('redirect_uri', config.callbackUrl);
      authorize.searchParams.set('response_type', 'code');
      authorize.searchParams.set('state', state);
      authorize.searchParams.set('scope', REQUIRED_SCOPES.join(' '));
      res.statusCode = 302;
      res.setHeader('Location', authorize.toString());
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Set-Cookie', `${STATE_COOKIE}=${browserBinding}; Path=/hermes-qa/team; HttpOnly; Secure; SameSite=Lax; Max-Age=300`);
      res.end();
      return undefined;
    },

    async callback(req) {
      const url = new URL(req.url, config.callbackUrl);
      const state = url.searchParams.get('state');
      const authorizationCode = url.searchParams.get('code');
      const stateRecord = state && states.get(state);
      if (state) states.delete(state);
      if (!stateRecord || stateRecord.expiresAt <= now() || !constantTimeEqual(stateRecord.browserBindingHash, digest(readCookie(req, STATE_COOKIE) ?? ''))) {
        throw authError('STATE_INVALID');
      }
      if (!authorizationCode || url.searchParams.has('error')) throw authError('AUTHORIZATION_DENIED');

      const tokenData = await requestJson(fetcher, `${config.apiBaseUrl}/authen/v2/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', client_id: APP_ID, client_secret: config.appSecret, code: authorizationCode, redirect_uri: config.callbackUrl }),
        cache: 'no-store'
      });
      const userAccessToken = tokenData.access_token;
      if (typeof userAccessToken !== 'string' || !userAccessToken || !Number.isFinite(tokenData.expires_in) || tokenData.expires_in <= 0) throw authError('TOKEN_EXCHANGE_REJECTED');
      const granted = new Set(String(tokenData.scope ?? '').split(/\s+/).filter(Boolean));
      if (!REQUIRED_SCOPES.every(scope => granted.has(scope))) throw authError('SCOPE_DENIED');

      const userData = await requestJson(fetcher, `${config.apiBaseUrl}/authen/v1/user_info`, {
        headers: { Authorization: `Bearer ${userAccessToken}` }, cache: 'no-store'
      });
      const user = userData.data;
      if (userData.code !== 0 || typeof user?.open_id !== 'string' || !user.open_id || user.tenant_key !== config.tenantKey) {
        throw authError('TENANT_OR_IDENTITY_DENIED');
      }
      const role = config.employeeRoles.get(user.open_id);
      if (!role) throw authError('EMPLOYEE_NOT_LICENSED');
      await checkGroupAccess(fetcher, config.apiBaseUrl, userAccessToken);

      const identity = Object.freeze({
        feishuVerified: true,
        employeeLicensed: true,
        designatedGroupAllowed: true,
        userId: user.open_id,
        authId: random(32).toString('base64url'),
        expiresAt: Math.min(now() + AUTH_TTL_MS, now() + tokenData.expires_in * 1000),
        role
      });
      identities.set(identity.authId, { identity, token: userAccessToken });
      return identity;
    },

    async verify(authId) {
      return (await verifyIdentity(authId)).identity;
    },

    async logout(authId) {
      identities.delete(authId);
    },

    async lookupMessages(authId, query, { signal, latest = false } = {}) {
      const record = await verifyIdentity(authId, signal);
      const range = readQuery(query);
      const url = new URL(`${config.apiBaseUrl}/im/v1/messages`);
      url.searchParams.set('container_id_type', 'chat');
      url.searchParams.set('container_id', GROUP_ID);
      url.searchParams.set('start_time', String(Math.floor(range.start.getTime() / 1000)));
      url.searchParams.set('end_time', String(Math.floor(range.end.getTime() / 1000)));
      url.searchParams.set('sort_type', latest ? 'ByCreateTimeDesc' : 'ByCreateTimeAsc');
      url.searchParams.set('page_size', '50');
      let pageToken = '';
      const messages = [];
      for (let page = 0; page < 50; page += 1) {
        if (pageToken) url.searchParams.set('page_token', pageToken);
        const result = await requestJson(fetcher, url, {
          headers: { Authorization: `Bearer ${record.token}` }, cache: 'no-store', ...(signal ? { signal } : {})
        });
        if (result.code !== 0 || !Array.isArray(result.data?.items)) throw authError('GROUP_QUERY_REJECTED');
        for (const item of result.data.items) {
          if (item.chat_id !== GROUP_ID || item.deleted) continue;
          const body = parseMessageBody(item.body?.content);
          const msgType = typeof item.msg_type === 'string' ? item.msg_type : '';
          const fileName = msgType === 'file' && typeof body?.file_name === 'string' ? body.file_name.slice(0, 240) : '';
          const text = msgType === 'post' ? postText(body) : typeof body?.text === 'string' ? body.text.slice(0, 4000) : '';
          if (!text && !fileName) continue;
          const rawTime = Number(item.create_time);
          const createTime = Number.isFinite(rawTime) && rawTime > 0 ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : 0;
          if (latest && !createTime) continue;
          messages.push({
            messageId: typeof item.message_id === 'string' ? item.message_id : '',
            msgType,
            fileName,
            text,
            createTime,
            parentId: typeof item.parent_id === 'string' ? item.parent_id : '',
            rootId: typeof item.root_id === 'string' ? item.root_id : '',
          });
        }
        if (latest) messages.sort((a, b) => b.createTime - a.createTime);
        if (latest && messages.length >= 3) return messages.slice(0, 3);
        if (!result.data.has_more) return messages;
        pageToken = result.data.page_token;
        if (typeof pageToken !== 'string' || !pageToken) throw authError('GROUP_QUERY_REJECTED');
      }
      throw authError('GROUP_QUERY_LIMIT');
    },

    async lookup(authId, query, options) {
      const messages = await this.lookupMessages(authId, query, options);
      return messages.map(message => message.text).filter(Boolean).join('\n');
    }
  });
}

/** @typedef {{appSecret: string, tenantKey: string, employeeRoles: Record<string, 'owner'|'reviewer'|'employee'>|Map<string, 'owner'|'reviewer'|'employee'>, callbackUrl: string, expectedOrigin?: string, groupId: string, apiBaseUrl?: string, authorizeUrl?: string, fetch?: typeof fetch, now?: () => number, randomBytes?: (size: number) => Buffer}} FeishuAuthOptions */
/** @typedef {{feishuVerified: true, employeeLicensed: true, designatedGroupAllowed: true, userId: string, authId: string, expiresAt: number, role: 'owner'|'reviewer'|'employee'}} FeishuIdentity */
/** @typedef {{start(req: {url?: string, headers?: Record<string, string|string[]|undefined>}, res: {statusCode: number, setHeader(name: string, value: string): void, end(): void}): undefined, callback(req: {url?: string, headers?: Record<string, string|string[]|undefined>}): Promise<FeishuIdentity>, verify(authId: string): Promise<FeishuIdentity>, logout(authId: string): Promise<void>, lookup(authId: string, query: {start: string|Date, end: string|Date}, options?: {signal?: AbortSignal}): Promise<string>, lookupMessages(authId: string, query: {start: string|Date, end: string|Date}, options?: {signal?: AbortSignal}): Promise<Array<{messageId: string, msgType: string, fileName: string, text: string, createTime: number, parentId: string, rootId: string}>>}} FeishuAuth */

function readConfig(options) {
  if (!options || options.appSecret === undefined || !/^[A-Za-z0-9]{32}$/.test(options.appSecret)) throw new TypeError('APP_SECRET_REQUIRED');
  if (typeof options.tenantKey !== 'string' || !options.tenantKey.trim()) throw new TypeError('TENANT_KEY_REQUIRED');
  if (!options.employeeRoles || !(options.employeeRoles instanceof Map || typeof options.employeeRoles === 'object')) throw new TypeError('EMPLOYEE_ROLES_REQUIRED');
  const entries = options.employeeRoles instanceof Map ? [...options.employeeRoles] : Object.entries(options.employeeRoles);
  const employeeRoles = new Map(entries);
  if (!employeeRoles.size || entries.some(([userId, role]) => !userId || !ROLES.has(role))) throw new TypeError('EMPLOYEE_ROLES_INVALID');
  if (options.groupId !== GROUP_ID) throw new TypeError('DESIGNATED_GROUP_REQUIRED');
  if (typeof options.callbackUrl !== 'string') throw new TypeError('CALLBACK_URL_REQUIRED');
  const callbackUrl = new URL(options.callbackUrl);
  if (callbackUrl.protocol !== 'https:' || callbackUrl.username || callbackUrl.password || callbackUrl.search || callbackUrl.hash || callbackUrl.pathname !== '/hermes-qa/team/callback') throw new TypeError('CALLBACK_URL_INVALID');
  if (options.expectedOrigin === undefined) {
    if (callbackUrl.hostname !== '47.116.177.58' || callbackUrl.port !== '8443') throw new TypeError('CALLBACK_URL_INVALID');
  } else {
    let expectedOrigin;
    try { expectedOrigin = new URL(options.expectedOrigin); } catch { throw new TypeError('EXPECTED_ORIGIN_INVALID'); }
    if (expectedOrigin.protocol !== 'https:' || expectedOrigin.origin !== options.expectedOrigin || callbackUrl.origin !== expectedOrigin.origin) throw new TypeError('CALLBACK_ORIGIN_MISMATCH');
  }
  if (options.authorizeUrl !== undefined && options.authorizeUrl !== DEFAULT_AUTHORIZE) throw new TypeError('AUTHORIZE_URL_INVALID');
  const apiBaseUrl = options.apiBaseUrl ?? DEFAULT_API;
  if (apiBaseUrl !== DEFAULT_API) throw new TypeError('API_BASE_URL_INVALID');
  return {
    appSecret: options.appSecret,
    tenantKey: options.tenantKey,
    employeeRoles,
    callbackUrl: callbackUrl.toString(),
    apiBaseUrl,
    authorizeUrl: options.authorizeUrl ?? DEFAULT_AUTHORIZE
  };
}

function readQuery(query) {
  if (!query || Object.keys(query).some(key => key !== 'start' && key !== 'end')) throw authError('QUERY_INVALID');
  const start = query.start instanceof Date ? query.start : new Date(query.start);
  const end = query.end instanceof Date ? query.end : new Date(query.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end || end.getTime() - start.getTime() > MAX_QUERY_DAYS * 86400000) throw authError('QUERY_INVALID');
  return { start, end };
}

function getLiveRecord(identities, authId, now) {
  if (typeof authId !== 'string') throw authError('AUTH_REQUIRED');
  const record = identities.get(authId);
  if (!record) throw authError('AUTH_REQUIRED');
  if (record.identity.expiresAt <= now) {
    identities.delete(authId);
    throw authError('AUTH_EXPIRED');
  }
  return record;
}

async function checkGroupAccess(fetcher, apiBaseUrl, token, signal) {
  const url = new URL(`${apiBaseUrl}/im/v1/messages`);
  url.searchParams.set('container_id_type', 'chat');
  url.searchParams.set('container_id', GROUP_ID);
  url.searchParams.set('page_size', '1');
  const result = await requestJson(fetcher, url, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', ...(signal ? { signal } : {})
  });
  if (result.code !== 0 || !Array.isArray(result.data?.items)) throw authError('DESIGNATED_GROUP_DENIED');
}

async function requestJson(fetcher, url, init) {
  let response;
  try {
    response = await fetcher(url, { ...init, redirect: 'error' });
  } catch {
    throw authError('FEISHU_UNAVAILABLE');
  }
  if (!response.ok) throw authError('FEISHU_REJECTED');
  try {
    return await response.json();
  } catch {
    throw authError('FEISHU_RESPONSE_INVALID');
  }
}

function postText(body) {
  const lines = typeof body?.title === 'string' ? [body.title] : [];
  if (Array.isArray(body?.content)) {
    for (const row of body.content) {
      if (!Array.isArray(row)) continue;
      const line = row.map(block => {
        if (block?.tag === 'at') return block.user_name ?? block.text;
        if (block?.tag === 'text' || block?.tag === 'a') return block.text;
      }).filter(text => typeof text === 'string').join('');
      if (line) lines.push(line);
    }
  }
  return lines.join('\n').trim().slice(0, 4000);
}

function parseMessageBody(content) {
  if (typeof content !== 'string') return null;
  try {
    const body = JSON.parse(content);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

function readCookie(req, name) {
  const cookieHeader = req.headers?.cookie;
  if (typeof cookieHeader !== 'string') return undefined;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator >= 0 && part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return undefined;
}

function digest(value) {
  return createHash('sha256').update(value).digest('base64url');
}

function constantTimeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && cryptoTimingSafeEqual(a, b);
}

function authError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}
