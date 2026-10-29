# Agent Note：taolu 的 PostgreSQL 客户端现在说真实服务器说的线格式

状态：已实现

[English](2026-10-09-taolu-pg-scram-wire-compat.md) | 中文

## 问题

`tool-mimic` 与 `tool-faers` 的手写 PostgreSQL 客户端对任何符合标准的服务器都会失败，因此 MIMIC/FAERS 预检无论凭据如何都不可能连上部署实例：

1. `tool-mimic` 的 `authenticateScram` 把 AuthenticationSASL 机制清单当作「count uint32 + cstrings」解析。真实消息是不带 count 的 cstring 序列加结尾 NUL（`SCRAM-SHA-256\0\0`），客户端把 `SCRA` 读成约 14 亿的计数，必然抛出 `the SCRAM mechanism list is malformed`。
2. `tool-faers` 的 `ScramSha256` 把 auth message 拼成 `server-first + client-final-without-proof`，漏掉了 RFC 5802 要求作为第一段的 `client-first-message-bare`。客户端签名因此错误，正确的密码也被每个合规服务器以 28P01（密码认证失败）回绝。
3. `tool-mimic` 的 `encodeDescribePortalMessage` 把 Describe 类型字节编码成 `cstring('P')`，多出的 NUL 被服务器以 08P01 `invalid message format` 拒绝，握手修好也跑不了任何查询。

每个脚本化假服务器都镜像了身旁的 bug：MIMIC 的规格发了虚构的 count 前缀，FAERS 的「服务器真实校验」助手用与客户端相同的错误公式重算 proof——两个套件全绿，线上格式却是错的。

## 决定

按 PostgreSQL 17 文档的线格式解析与校验。机制清单按 cstring 序列读到载荷末尾，容忍结尾 NUL；FAERS 的 auth message 为 `client-first-bare + ',' + server-first + ',' + client-final-without-proof`，bare 段由 `clientFirstMessage.slice(GS2_HEADER.length)` 推导，`n,,` 用命名常量而不是魔数 3；Describe 类型字节是一个裸字节。假服务器同步改成相同字节——MIMIC 脚本发送 `SCRAM-SHA-256\0\0`，`scramVerifyServerSide` 增加 `clientFirstBare` 参数并按 RFC 公式重算——回归一旦发生会当场打红套件，而不是与客户端互相印证。

## 后果

两个客户端都能在部署服务器（PostgreSQL 17.10）上完成 SCRAM-SHA-256 并应答 `SELECT current_database()`；malformed 清单与空清单的拒绝行为及其测试保持不变。`tool-mimic` 的 SCRAM 核心数学本来就是对的（RFC 7677 向量钉着），未动。

## 测试

`pg-client.spec.ts` 与 `integration.spec.ts`（tool-mimic）发送真实的机制清单字节；`postgres-client.spec.ts`（tool-faers）按 RFC 正确公式校验客户端 proof，RFC 7677 向量用例继续钉住核心数学。套件之外，一个一次性探针脚本经两个包自己的连接契约打开了两个数据库，并打印了服务器报告的版本。
