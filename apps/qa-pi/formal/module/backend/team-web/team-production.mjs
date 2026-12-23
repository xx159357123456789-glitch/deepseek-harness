import { isAbsolute } from 'node:path';
import { createTeamHandler } from './team-handler.mjs';

export async function createProductionTeam(options) {
  validateOptions(options);
  const [{ createFeishuAuth }, { createRelay }] = await Promise.all([
    import('../team-feishu/index.mjs'),
    import('../team-relay/index.mjs'),
  ]);
  const auth = createFeishuAuth({ ...options.feishu, expectedOrigin: options.expectedOrigin });
  const relay = createRelay({ ...options.relayOptions, trustedDeviceKeys: options.trustedDeviceKeys ?? options.relayOptions?.trustedDeviceKeys ?? {}, taskSigningKey: options.taskSigningKey ?? options.relayOptions?.taskSigningKey });
  const suppliedEngine = await options.engineFactory({ relay });
  if (typeof suppliedEngine?.chat !== 'function') throw new TypeError('PI_CHAT_REQUIRED');
  const handler = createTeamHandler({
    auth,
    relay,
    deviceHandler: relay.deviceHandler,
    cleanEngineChat: suppliedEngine.chat.bind(suppliedEngine),
    cleanEngineToolAllowlist: options.engineToolAllowlist || [],
    storePath: options.storePath,
    expectedOrigin: options.expectedOrigin,
  });
  return Object.freeze({
    handler,
    relay,
    async close() {
      await suppliedEngine?.close?.();
    },
  });
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('TEAM_OPTIONS_REQUIRED');
  if (!options.feishu || typeof options.feishu !== 'object' || Array.isArray(options.feishu)) throw new TypeError('FEISHU_OPTIONS_REQUIRED');
  if (typeof options.feishu.appSecret !== 'string' || !/^[A-Za-z0-9]{32}$/u.test(options.feishu.appSecret)) throw new TypeError('FEISHU_APP_SECRET_REQUIRED');
  if (typeof options.feishu.tenantKey !== 'string' || !options.feishu.tenantKey.trim()) throw new TypeError('FEISHU_TENANT_KEY_REQUIRED');
  if (typeof options.feishu.callbackUrl !== 'string' || !options.feishu.callbackUrl.trim()) throw new TypeError('FEISHU_CALLBACK_URL_REQUIRED');
  if (typeof options.feishu.groupId !== 'string' || !options.feishu.groupId.trim()) throw new TypeError('FEISHU_GROUP_ID_REQUIRED');
  const roleEntries = options.feishu.employeeRoles instanceof Map ? [...options.feishu.employeeRoles] : Object.entries(options.feishu.employeeRoles || {});
  if (!roleEntries.length || roleEntries.some(([userId, role]) => !userId || !['owner', 'reviewer', 'employee'].includes(role))) throw new TypeError('FEISHU_EMPLOYEE_ROLES_REQUIRED');
  if (options.engineToolAllowlist !== undefined && (!Array.isArray(options.engineToolAllowlist) || options.engineToolAllowlist.some(name => !['kb_search', 'pubmed_search', 'feishu_search'].includes(name)) || new Set(options.engineToolAllowlist).size !== options.engineToolAllowlist.length)) throw new TypeError('CLEAN_ENGINE_TOOL_ALLOWLIST_INVALID');
  if (typeof options.engineFactory !== 'function') throw new TypeError('PI_FACTORY_REQUIRED');
  if (typeof options.storePath !== 'string' || !isAbsolute(options.storePath)) throw new TypeError('TEAM_STORE_PATH_ABSOLUTE_REQUIRED');
  if (typeof options.expectedOrigin !== 'string') throw new TypeError('TEAM_ORIGIN_REQUIRED');
  let origin;
  try { origin = new URL(options.expectedOrigin); } catch { throw new TypeError('TEAM_ORIGIN_INVALID'); }
  if (origin.origin !== options.expectedOrigin || origin.protocol !== 'https:') throw new TypeError('TEAM_ORIGIN_HTTPS_REQUIRED');
}
