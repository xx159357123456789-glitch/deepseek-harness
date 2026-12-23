// BrowserOS neo 取证助手（verify-scheme-studio 技能辅助，非业务代码）。
// 对指定的 neo 页面 id 做一次只读取证：无障碍快照存 .txt、整页截图存 .png。
// 不导航、不点击、不改页面——只观察。驱动（导航/点击/填表）一律走 mcp__browseros-neo__* 工具。
// 用法：
//   node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/neo-capture.mjs <pageId> <输出前缀>
// 例：
//   node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/neo-capture.mjs 42 D:/sqtl/.proofs/verify-scheme-studio/run1/geo-dialog
// 产出：<前缀>.snapshot.txt 与 <前缀>.png（wx 模式，已存在即报错——证据不被覆盖）。
// 依赖：本机 BrowserOS neo MCP 端点 http://127.0.0.1:9010/mcp（与本会话工具同源，只读调用）。

import {writeFile} from 'node:fs/promises';

const page = Number(process.argv[2]);
const prefix = process.argv[3];
if (!Number.isInteger(page) || !prefix) throw Error('usage: neo-capture.mjs <pageId> <output-prefix>');

const headers = {'content-type': 'application/json', accept: 'application/json, text/event-stream'};
const endpoint = 'http://127.0.0.1:9010/mcp';
let id = 0;
async function post(method, params) {
  const r = await fetch(endpoint, {method: 'POST', headers, body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params})});
  if (!headers['mcp-session-id']) headers['mcp-session-id'] = r.headers.get('mcp-session-id');
  const lines = (await r.text()).split('\n').filter((x) => x.startsWith('data: {'));
  if (!lines.length) throw Error('No response from neo MCP endpoint');
  const v = JSON.parse(lines.at(-1).slice(6));
  if (v.error || v.result?.isError) throw Error(JSON.stringify(v.error ?? v.result));
  return v.result;
}
const call = (name, args) => post('tools/call', {name, arguments: args});

await post('initialize', {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'claude', version: '1'}});
await fetch(endpoint, {method: 'POST', headers, body: JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'})});

const snapshot = await call('snapshot', {page});
await writeFile(`${prefix}.snapshot.txt`, snapshot.content.map((x) => x.text ?? '').join('\n'), {flag: 'wx'});
const shot = await call('screenshot', {page, format: 'png'});
const data = shot.content.find((x) => x.type === 'image')?.data;
if (!data) throw Error('Screenshot missing from neo response');
await writeFile(`${prefix}.png`, Buffer.from(data, 'base64'), {flag: 'wx'});
console.log(`NEO-CAPTURE OK page ${page} -> ${prefix}.snapshot.txt + ${prefix}.png`);
