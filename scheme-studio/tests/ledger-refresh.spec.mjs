// 售前方案台 · 「刷新台账」加载反馈与结果提示 —— 纯逻辑 + 带时限请求测试
// （node:test，零依赖；不启服务、不碰浏览器，只测可测的纯函数与请求封装。）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSyncSuccess,
  formatSyncError,
  formatFollowUpFailure,
  canStartLedgerRefresh,
  requestLedgerSync,
  requestActivityTags,
  LEDGER_REFRESH_TIMEOUT_MS,
  LEDGER_SUCCESS_HIDE_MS,
} from '../app.js';

/* ---------- 成功文案 ---------- */

test('成功① 文案含接口三个数字（台账行数 / 准入条数 / 模板总数）', () => {
  const text = formatSyncSuccess({ ok: true, rowCount: 207, standardizedRows: 2, admittedIds: ['a', 'b'], total: 52 });
  assert.equal(text, '已刷新：台账 207 行，准入 2 条（共 52 条模板）');
  assert.match(text, /207/);
  assert.match(text, /2/);
  assert.match(text, /52/);
});

test('成功② 缺字段不编造：缺失数字如实显示 0', () => {
  assert.equal(formatSyncSuccess({}).trim(), '已刷新：台账 0 行，准入 0 条（共 0 条模板）');
  assert.equal(formatSyncSuccess(null), '已刷新：台账 0 行，准入 0 条（共 0 条模板）');
});

/* ---------- 失败文案（各状态码可读） ---------- */

test('失败① 403：说明刷新功能被关闭，并带服务端原因', () => {
  const text = formatSyncError(403, { error: '台账刷新已关闭（LEDGER_SYNC_DISABLED=1）' });
  assert.match(text, /关闭/);
  assert.match(text, /LEDGER_SYNC_DISABLED/);
  assert.match(formatSyncError(403, null), /刷新已关闭/);
});

test('失败② 409：保持「正在刷新」语义（有服务端原因优先用它）', () => {
  assert.equal(formatSyncError(409, { error: '正在刷新中，请稍候' }), '正在刷新中，请稍候');
  assert.match(formatSyncError(409, null), /正在刷新/);
});

test('失败③ 429：保持「刚刷新过」语义（无原因时给回落文案）', () => {
  assert.equal(formatSyncError(429, { error: '刚刷新过，请 2 秒后再试' }), '刚刷新过，请 2 秒后再试');
  assert.match(formatSyncError(429, null), /刚刷新过/);
});

test('失败④ 502：明确是拉取台账失败，带原因', () => {
  assert.match(formatSyncError(502, { error: '飞书接口超时' }), /拉取飞书台账失败/);
  assert.match(formatSyncError(502, { error: '飞书接口超时' }), /飞书接口超时/);
  assert.match(formatSyncError(502, null), /未知原因/);
});

test('失败⑤ 网络层失败（状态 0）与未知状态码都有可读文案', () => {
  assert.match(formatSyncError(0, null), /网络异常/);
  assert.match(formatSyncError(0, { error: 'Failed to fetch' }), /Failed to fetch/);
  assert.equal(formatSyncError(500, null), '刷新失败（HTTP 500）');
  assert.equal(formatSyncError(500, { error: '服务端炸了' }), '服务端炸了');
});

/* ---------- 按钮可点判断 ---------- */

test('可点判断：刷新中或按钮禁用时不可再点', () => {
  assert.equal(canStartLedgerRefresh(), true);
  assert.equal(canStartLedgerRefresh({}), true);
  assert.equal(canStartLedgerRefresh({ inFlight: true }), false);
  assert.equal(canStartLedgerRefresh({ buttonDisabled: true }), false);
  assert.equal(canStartLedgerRefresh({ inFlight: true, buttonDisabled: true }), false);
});

/* ---------- 带时限请求 ---------- */

test('请求① 永不返回 + 50ms 时限 → 有限时间内以 TIMEOUT 拒绝', async () => {
  const started = Date.now();
  const hangFetch = () => new Promise(() => {});
  await assert.rejects(
    requestLedgerSync({ timeoutMs: 50, fetchImpl: hangFetch }),
    (err) => {
      assert.equal(err.code, 'TIMEOUT');
      assert.match(err.message, /超时/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 2000, '必须在有限时间内拒绝');
  assert.equal(LEDGER_REFRESH_TIMEOUT_MS, 30000, '缺省时限 30 秒');
  assert.equal(LEDGER_SUCCESS_HIDE_MS, 4000, '成功提示 4 秒后隐藏');
});

test('请求② 成功：POST /api/sync-ledger 并原样返回接口数据', async () => {
  let seen = null;
  const okFetch = async (url, init) => {
    seen = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, rowCount: 207, standardizedRows: 2, admittedIds: ['x', 'y'], total: 52 }),
    };
  };
  const data = await requestLedgerSync({ fetchImpl: okFetch, timeoutMs: 1000 });
  assert.equal(seen.url, '/api/sync-ledger');
  assert.equal(seen.init.method, 'POST');
  assert.equal(data.rowCount, 207);
  assert.equal(formatSyncSuccess(data), '已刷新：台账 207 行，准入 2 条（共 52 条模板）');
});

test('请求③ 非 2xx（429）→ 拒绝并带状态码，套进失败文案是「刚刷新过」语义', async () => {
  const busyFetch = async () => ({
    ok: false,
    status: 429,
    json: async () => ({ ok: false, error: '刚刷新过，请 2 秒后再试' }),
  });
  await assert.rejects(
    requestLedgerSync({ fetchImpl: busyFetch, timeoutMs: 1000 }),
    (err) => {
      assert.equal(err.status, 429);
      assert.equal(formatSyncError(err.status, { error: err.message }), '刚刷新过，请 2 秒后再试');
      return true;
    }
  );
});

/* ---------- 跟随 GET（刷新成功后拉页面清单） ---------- */

test('跟随① 成功：GET /api/activity-tags 并解析 JSON', async () => {
  let seen = null;
  const okFetch = async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200, json: async () => ({ ok: true, available: true, tags: [{ label: '肿瘤', count: 3 }], admittedIds: ['t1'] }) };
  };
  const data = await requestActivityTags({ fetchImpl: okFetch, timeoutMs: 1000 });
  assert.equal(seen.url, '/api/activity-tags');
  assert.equal(seen.init.method, 'GET');
  assert.equal(data.available, true);
  assert.deepEqual(data.admittedIds, ['t1']);
});

test('跟随② 非 2xx：拒绝并带状态码与原因', async () => {
  const failFetch = async () => ({ ok: false, status: 500, json: async () => ({ ok: false, error: '服务端内部错误' }) });
  await assert.rejects(
    requestActivityTags({ fetchImpl: failFetch, timeoutMs: 1000 }),
    (err) => {
      assert.equal(err.code, 'HTTP_ERROR');
      assert.equal(err.status, 500);
      assert.match(err.message, /服务端内部错误/);
      return true;
    }
  );
});

test('跟随③ 永不返回 + 50ms 时限 → 有限时间内以 TIMEOUT 拒绝', async () => {
  const started = Date.now();
  const hangFetch = () => new Promise(() => {});
  await assert.rejects(
    requestActivityTags({ fetchImpl: hangFetch, timeoutMs: 50 }),
    (err) => {
      assert.equal(err.code, 'TIMEOUT');
      assert.match(err.message, /超时/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 2000, '必须在有限时间内拒绝');
});

test('跟随④ 2xx 但响应不是 ok:true → BAD_RESPONSE，不当成功', async () => {
  const weirdFetch = async () => ({ ok: true, status: 200, json: async () => ({ available: false }) });
  await assert.rejects(requestActivityTags({ fetchImpl: weirdFetch, timeoutMs: 1000 }), (err) => {
    assert.equal(err.code, 'BAD_RESPONSE');
    return true;
  });
});

/* ---------- 跟随失败的界面文案（与「刷新本身失败」区分） ---------- */

test('跟随⑤ 文案区分：服务端已刷新、页面清单没更新、清单保持不变（不是成功文案）', () => {
  const timeoutText = formatFollowUpFailure({ rowCount: 207 }, { code: 'TIMEOUT', message: '请求超时（30 秒未响应）' });
  assert.match(timeoutText, /服务端已刷新/);
  assert.match(timeoutText, /台账 207 行/);
  assert.match(timeoutText, /页面清单没更新/);
  assert.match(timeoutText, /超时/);
  assert.match(timeoutText, /清单保持不变/);
  assert.ok(!timeoutText.startsWith('已刷新：'), '不得冒充成功文案');

  const httpText = formatFollowUpFailure({ rowCount: 52 }, { code: 'HTTP_ERROR', status: 500, message: '服务端内部错误' });
  assert.match(httpText, /HTTP 500/);
  assert.match(httpText, /服务端内部错误/);
  assert.match(httpText, /清单保持不变/);
  // 与「刷新本身失败」的文案明显不同：不含「拉取飞书台账失败」
  assert.ok(!/拉取飞书台账失败/.test(httpText));
});
