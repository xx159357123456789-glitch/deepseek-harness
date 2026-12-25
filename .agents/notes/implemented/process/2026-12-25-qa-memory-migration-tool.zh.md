# Agent Note: 审查后的 5433 到 18889 答疑记忆迁移工具

Status: implemented

[English](2026-12-25-qa-memory-migration-tool.md) | 中文

## 问题

团队答疑助手的带教记忆以 Hindsight 经历库保存。本地 `sqtlonboarding` Postgres（经回环 Hindsight API 暴露）中的有效语料（12 个库共 44 条真实条目）要迁到云端 `127.0.0.1:18889` 服务和用户运行目录，途中不得泄漏本机账号、主机路径或凭据文本，重试迁移也不得产生重复。引擎（`candidate.py`）从运行目录文件加载 method/knowledge 资产，而 experience 只通过 `role-assets.json` 中指向 `hindsight_bank` 名称的记录登记；只写库不登记、或只登记不写库的迁移，产出引擎会静默忽略的数据。

## 决策

`apps/qa-pi/formal/engine/memory_migration.py` 用四个子命令消费一份审查包（JSONL，每行一个资产，携带 `kind`、稳定 `asset_id` 和来源出处）完成整个流程：

- `migrate` — experience 以确定性 document key（`onboarding-<scope16><sha256(bank/memory_id)[:16]>`）写入 Hindsight 库，写入前先经 `memories/list` 查重，重跑零新增。每个库在运行目录 `role-assets.json` 登记 `{id, kind: "experience", scope: "方案答疑经历", title: "历史经历", version: 1, active: true, hindsight_bank}`。method/knowledge 按 `_write_non_experience` 的正文格式写成 `skills/<id>/SKILL.md` / `knowledge/<id>.md`，并附匹配的清单记录。引擎自加的记录（受保护的 `style` 行）在重跑时保留；有实际写入时追加一行 `role-changes.jsonl` 审计。
- `verify` — 导入真实 `candidate` 模块跑一次固定提案的 `run_turn`，并在以下情况失败：召回为空（或对第二个未登记用户不空）、期望片段与所选 method 未进系统提示、提示中出现 `教你：` / `【项目：` / `[experience:` 标记或任何清洗模式。
- `count` — 报告各库有效记忆条数，用于预检与幂等验证。
- `serve-stub` — 仅限回环的 stdlib Hindsight 替身（朴素 bigram 召回）供测试使用；拒绝 Postgres 端口 5433/5434，并禁止二次绑定（`allow_reuse_address = False`）——在 Windows 上否则两个进程会静默共享同一端口。

工具内建三道护栏。地址必须是回环 HTTP 且不得是 5433/5434（迁移只面向隔离 Hindsight 服务）。清洗护栏在任何本机账号、盘符/UNC/unix 路径、凭据形关键词、手机号或邮箱命中时整包拒绝。资产 id 与 document key 均为稳定派生，Hindsight 与清单两层都保持幂等。

默认库 `onboarding-memory-local` 无法被 `candidate.py` 引用——其召回从登记名派生 `onboarding-project-<hash>` 库 id——因此该库的 experience 条目迁入命名库（`方案答疑通用带教`），九个项目库保留原名。工具的库 id 派生被测试断言与 `memory_reader._scope` 相等，写入与召回永远命中同一库。

## 替代方案

- **pg_dump 直接恢复原始行** — 拒绝：云端 schema 须经服务写入（向量化、分块、别名），直灌表会绕过 `memory_reader` 依赖的 API 契约。
- **逐条 experience 记录（36 行）** — 拒绝：`candidate.py` 每轮对每条记录查询一个库；按库记录（10 行）匹配来源分组并压小提示上下文，代价是放弃逐条标记，因此迁移条目不带标记（召回输出保持干净）。
- **测试中 monkey-patch `memory_reader`**（`pi.test.mjs` 替身风格）— 引擎既有测试保留该风格，本套件拒绝：迁移工具的价值在精确 REST 行为、传输层幂等和库 id 路由，补丁无法覆盖。

## 后果

- 迁移包是审查决定的唯一载体；工具不自行分类，泄漏包在任何文件系统或网络写入前失败。
- 迁移幂等但不自清理：修订包若改名某库会留下旧库；引擎撤销过的记录不会因重跑复活。
- verify 按设计会写目标运行目录（清单、会话文件）；它是沙箱证明，不是只读检查，不得指向真实用户目录。
- 替身召回是子串打分而非向量检索——它证明路由、登记与零泄漏，不证明排序质量。

## 测试

`apps/qa-pi/memory-migration.test.mjs`（node --test，四个测试）：对替身的完整迁移/幂等重跑/count 循环；泄漏包在任何写入前被拒；库 id 与 `memory_reader._scope` 等价；经真实读取器的端到端 `candidate.run_turn` 召回（含跨用户隔离与轮后幂等重跑）。
