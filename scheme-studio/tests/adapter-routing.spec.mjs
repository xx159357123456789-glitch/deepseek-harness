/* 适配器上游分流测试（P0 二次打回 2026-11-24）：路径→上游映射纯函数断言。
   adapter.mjs 直接运行时监听 43182（isMain 守卫），测试 import 纯函数不占端口。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { UPSTREAM_ROUTES, upstreamOf, ALLOWED } from '../../architect/launch/cloud-tunnel/adapter.mjs';

test('①① FAERS 路径 → gongzuotai 后端 3006（七业务端点全部）', () => {
  const faersPaths = [
    '/api/faers/drug/resolve',
    '/api/faers/query/indications',
    '/api/faers/query/reactions-soc',
    '/api/faers/query/disease-indication-count',
    '/api/faers/query/disease-reaction-count',
    '/api/faers/query/disease-drug-count',
    '/api/faers/query/meddra-pt-search',
  ];
  for (const p of faersPaths) {
    const up = upstreamOf(p);
    assert.deepEqual(up, { host: '127.0.0.1', port: 3006 }, `FAERS 端点应分流 3006：${p}`);
  }
});

test('①② MIMIC 路径 → 旧网关 3180 原样；未匹配路径回落 3180', () => {
  const up = upstreamOf('/api/mimic/check');
  assert.deepEqual(up, { host: '127.0.0.1', port: 3180 }, 'MIMIC 聚合接口仍走旧网关');
  // /api/faers/search 为旧网关聚合接口（3006 无此路由）→ 落默认 3180（行为不变）
  assert.deepEqual(upstreamOf('/api/faers/search'), { host: '127.0.0.1', port: 3180 }, '旧聚合接口（faers/search）仍 3180');
  assert.deepEqual(upstreamOf('/other/path'), { host: '127.0.0.1', port: 3180 }, '未匹配回落默认旧网关');
});

test('①③ 注册表与白名单结构一致（防漂移）：坏端点不进结构，白名单全覆盖', () => {
  // 结构断言（不用源码 grep——注释里合法提到坏端点属文档）
  const badPaths = ['reactions-pt', 'indi/resolve', '/api/model-key'];
  for (const bad of badPaths) {
    for (const r of UPSTREAM_ROUTES) {
      assert.ok(!r.prefix.includes(bad), `路由前缀不得含坏端点片段：${r.prefix} ⊃ ${bad}`);
    }
  }
  const badWhitelist = [...ALLOWED].filter((p) => badPaths.some((b) => p.includes(b)));
  assert.deepEqual(badWhitelist, [], `白名单不得含坏端点：${badWhitelist.join(',')}`);
  // 白名单全覆盖：每个 /api/faers/ 白名单条目都有路由前缀承接
  for (const p of [...ALLOWED]) {
    assert.ok(
      p === '/api/mimic/check' || UPSTREAM_ROUTES.some((r) => p.startsWith(r.prefix)),
      `白名单端点应有路由承接：${p}`
    );
  }
});
