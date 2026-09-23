# 局域网业务端口的开放浏览器认证模式

## 背景

taolu 售前产品在单一局域网业务端口上服务同事（2026-09-20 用户裁定：3180 绑定全部接口，承载产品页、安装包分发与更新器）。connection 插件的浏览器认证按进程生成随机启动令牌，并把所有请求挡在令牌换 cookie 的交换之后，打印出的 URL 无法分享：同事直接打开端口地址只会得到 `dsh web authentication required; reopen the URL printed by dsh web`。

## 决策

`client-connection` 新增 `browserAuth` 配置字段，取值 `'token-cookie'`（默认，即既有行为）与 `'open'`。open 模式创建放行版 `BrowserAuth.createOpen()`：不生成启动令牌，`authenticatedUrl` 返回干净根 URL，`authorizeIndex`/`isAuthenticated` 接受所有请求。`api-request-trust.ts` 的 `/api` Host/Origin 信任栅栏在两种模式下都生效。`packages/bundle/taolu-web/cordis.patch.yml` 重述 connection 行并设 `browserAuth: open`。

## 放弃了什么

选择加入的部署放弃浏览器会话认证：能触达端口的人即可使用 agent 及其进程持有的凭据。默认模式与全部既有部署的令牌闸门不变；DNS rebinding 与跨站防御在两种模式下都保持。

## 验证

包 vitest 164/164，含新增 open 模式用例（干净 URL、无 cookie 服务 index、无 cookie 信任）；`tsc -b packages/client/connection` 零错；taolu 在 3180 重启后无令牌可访问 `/` 与 `/api`。
