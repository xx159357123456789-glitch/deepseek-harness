# Agent Note: KB 业务包与本地先行的入库管线

Status: implemented

[English](2026-11-16-kb-ingest-pipeline.md) | 中文

## Problem

AI 知识助手（交接文档 `D:\zstp\AI知识助手_交接文档评审\交接说明_提取.md`，里程碑规格 `architect/specs/KB-M2-001.md`）需要一条来源处理链——B 站/网页链接进，获取、不可变快照、简报解读、持久记录、当日查询——它必须与既有 taolu 业务并行存在，且不改框架 `packages/` 行为。契约（§6）要求：不可变来源快照、区分「同内容复用」与「新版本」的幂等入库、从第一轮开始的用量记账、以及把外部内容严格当数据的提示注入规则（R05）。

## Decision

新增 `packages/kb/` 包组承载业务层，与 `packages/taolu/` 平行：

- `source-store` —— 经 `node:sqlite` 用 SQLite（零新增运行时依赖），每个数据根一个文件（`<dataRoot>/kb.sqlite`），快照是 `snapshots/<sourceId>/` 下的纯文本文件，后续版本绝不改写。幂等键 = 规范化 URL + SHA-256 内容哈希；内容不变复用来源，内容变化开新版本。`Run` 行按幂等键计尝试次数并复用成功运行；`Usage` 行保持 actual/estimated/unknown 三档（unknown 绝不记成零）。
- `fetch-video` —— 字幕优先的 B 站获取：带 SESSDATA cookies 走 player API，每条来源强制覆盖率判定（M0 探测实测 AI 字幕覆盖低至 7%/19%），弹幕只作元数据辅助语料，60 分钟拒收规则，以及对接本地部署 sherpa-onnx 服务的 OpenAI `/audio/transcriptions` 方言音频兜底。
- `fetch-web` —— 有界抓取 + `@mozilla/readability` 正文提取；这是 KB 包组引入的唯一新运行时依赖（jsdom 钉在根 devDependency 既有版本）。
- `interpret` —— 结构性注入防线下的简报生成：每次调用的随机围栏包裹内容，内容无法伪造围栏关闭行，解读规则是编译期常量，覆盖判定是管线输入。缺 API key 经仓库现有配置解析（web profile patch 的 `apiKeyEnv` 名，再到 `~/.dsh/.credentials.yaml` refs），返回结构化 `missing-key` 失败，绝不编造简报。
- `pipeline` —— 带分环节失败持久化的编排（失败快照明确标记「非内容、不得生成摘要」）与临时当日查询入口（`queryToday`/`searchToday`），由 `src/cli.ts` 驱动，数据根取 `--data-root`/`KB_DATA_ROOT`。

全部网络与进程边界都是可注入参数，vitest 套件因此离线运行。

## Alternatives considered

- **现在就做 Cordis 工具插件** —— M2 拒绝：里程碑规格把正式查询/派发面留给 M3+；纯库加 CLI 避免发明里程碑尚未规定的产品面。这些包不注册任何东西，日后升级为工具是纯增量。
- **SQLite 驱动依赖（better-sqlite3）** —— 拒绝：Node 24 内建 `node:sqlite` 覆盖单进程同步访问模式，依赖图保持不变。
- **正则/DOM 启发式正文提取** —— 按仓库 dependencies-over-hand-rolling 政策拒绝；readability 加 jsdom 是评审注记点名的维护中的标准组合。
- **LLM 判卷式注入过滤** —— 拒绝：启发式过滤可被抵赖；围栏加固定规则的结构可逐字节测试（套件证明敌意材料只进围栏、`rm -rf` 类行始终是数据）。

## Consequences

- KB 业务可作为整体组部署（服务器部署镜像 taolu：装组、不挂载），且 `.kb-data/` 已 gitignore，业务数据永不入库。
- 覆盖率与失败语义在类型与记录中端到端强制：partial 不可能悄悄读成 full，失败/拒收来源带着停下的环节持久化。
- 当日查询目前是当日记录上的子串检索；中英混合召回质量属 M3 议题（评审注记 T3：FTS5 trigram 或 jieba），此处不冒充已解决。
- 加入 `@mozilla/readability` 后首次 `pnpm install` 会让 lockfile 长出该子树；无其他依赖移动。

## Testing

`packages/kb/*/tests`（57 例）覆盖规范化/幂等/版本化、分环节获取失败、覆盖率判定、拒收规则、端到端注入防线、运行复用与用量三档、当日查询。全部离线跑注入式 fetcher。

## Related

- [KB-M2-001 里程碑规格](../../../architect/specs/KB-M2-001.md)
- [M0 收尾汇总](../../../architect/audits/KB-M0-001-CLOSING-SUMMARY.md)
