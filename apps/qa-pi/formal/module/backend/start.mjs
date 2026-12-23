import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { createEngine } from '../../bridge/index.mjs';
import { createProductionTeam } from './team-web/team-production.mjs';

function required(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name}_REQUIRED`);
  return value;
}

function absolute(name) {
  const value = required(name);
  if (!isAbsolute(value)) throw new Error(`${name}_MUST_BE_ABSOLUTE`);
  return value;
}

function optionalAbsolute(name) {
  const value = process.env[name];
  if (!value) return null;
  if (!isAbsolute(value)) throw new Error(`${name}_MUST_BE_ABSOLUTE`);
  return value;
}

/** Create the Pi team handler from the host environment without opening another listener. */
export async function configuredTeam() {
  const roleFile = absolute('TEAM_EMPLOYEE_ROLES_FILE');
  const deviceKeysFile = optionalAbsolute('TEAM_TRUSTED_DEVICE_KEYS_FILE');
  const taskSigningKeyFile = optionalAbsolute('TEAM_DEVICE_TASK_SIGNING_KEY_FILE');
  const configuredToolAllowlist = process.env.TEAM_ENGINE_TOOLS;
  if (typeof configuredToolAllowlist !== 'string') throw new Error('TEAM_ENGINE_TOOLS_REQUIRED');
  const engineToolAllowlist = configuredToolAllowlist.split(',').map(name => name.trim()).filter(Boolean);
  if (engineToolAllowlist.some(name => !['kb_search', 'pubmed_search', 'feishu_search'].includes(name)) || new Set(engineToolAllowlist).size !== engineToolAllowlist.length) throw new Error('TEAM_ENGINE_TOOLS_INVALID');
  const employeeRoles = JSON.parse(await readFile(roleFile, 'utf8'));
  const trustedDeviceKeys = deviceKeysFile ? JSON.parse(await readFile(deviceKeysFile, 'utf8')) : {};
  const taskSigningKey = taskSigningKeyFile ? (await readFile(taskSigningKeyFile, 'ascii')).trim() : undefined;
  if (!employeeRoles || Array.isArray(employeeRoles) || typeof employeeRoles !== 'object') throw new Error('TEAM_EMPLOYEE_ROLES_INVALID');
  if (!trustedDeviceKeys || Array.isArray(trustedDeviceKeys) || typeof trustedDeviceKeys !== 'object') throw new Error('TEAM_TRUSTED_DEVICE_KEYS_INVALID');

  const origin = required('TEAM_EXPECTED_ORIGIN');
  return createProductionTeam({
    feishu: {
      appSecret: required('TEAM_FEISHU_APP_SECRET'),
      tenantKey: required('TEAM_FEISHU_TENANT_KEY'),
      employeeRoles,
      callbackUrl: required('TEAM_FEISHU_CALLBACK_URL'),
      groupId: required('TEAM_FEISHU_GROUP_ID'),
    },
    engineToolAllowlist,
    trustedDeviceKeys,
    taskSigningKey,
    engineFactory: createEngine,
    storePath: absolute('TEAM_STORE_PATH'),
    expectedOrigin: origin,
  });
}

if (import.meta.main) {
  const production = await configuredTeam();
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      const handled = await production.handler(req, res, pathname);
      if (handled === false && !res.headersSent) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('Not found');
      }
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      if (!res.writableEnded) res.end('{"error":"请求未完成。"}');
    }
  });

  const port = Number(required('TEAM_PORT'));
  if (!Number.isInteger(port) || (port !== 0 && port < 1024) || port > 65535) throw new Error('TEAM_PORT_INVALID');
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  process.stdout.write(`SQTL Pi QA module listening on 127.0.0.1:${server.address().port}\n`);

  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await new Promise(resolve => server.close(resolve));
    await production.close();
  }
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    close().then(() => { process.exitCode = 0; }, () => { process.exitCode = 1; });
  });
}
