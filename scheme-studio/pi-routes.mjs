import { readFile } from 'node:fs/promises';

/** Load both Pi surfaces only when the site enables the shared listener. */
export async function loadPi(configPath) {
  const { configuredTeam } = await import('../apps/qa-pi/formal/module/backend/start.mjs');
  const { createWorkbench } = await import('../apps/qa-pi/taolu/index.mjs');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  if (config.publicOrigin !== process.env.TEAM_EXPECTED_ORIGIN) throw Error('PI_ORIGIN_MISMATCH');
  return { team: await configuredTeam(), createWorkbench, config };
}

/** Mount the account and employee sessions on separate paths and retain their own auth checks. */
export function mountPi(server, { team, createWorkbench, config }) {
  const workbench = createWorkbench(server, config, '/workbench/');
  if (team.close) server.once('close', () => team.close());
  return async (req, res, path) => {
    const redirect = location => {
      res.writeHead(307, { location, 'cache-control': 'no-store' }).end();
      return true;
    };
    if (path === '/hermes-qa' || path === '/workbench') return redirect(path + '/');
    if (path.startsWith('/api/qa/')) {
      if (!/^\/api\/qa\/(team|relay|login|callback|health|logout|me|sessions|role|learning|experience|group-search)(?:\/|$)/.test(path)) return false;
      const suffix = req.url.slice('/api/qa/'.length);
      const prefix = /^\/api\/qa\/(team|relay)(?:\/|$)/.test(path) ? '/hermes-qa/' : '/hermes-qa/team/';
      return redirect(prefix + suffix);
    }
    if (path.startsWith('/hermes-qa/')) {
      if (await team.handler(req, res, path) === false) res.writeHead(404).end();
      return true;
    }
    if (['/workbench/', '/workbench.mjs', '/login', '/logout'].includes(path) || path.startsWith('/api/session/')) {
      await workbench(req, res);
      return true;
    }
    return false;
  };
}
