# Agent Note: 产品默认模型切换 DeepSeek 与双键过渡契约

Status: implemented

[English](2026-10-14-model-switch-deepseek.md) | 中文

## 问题

产品出厂的会话默认模型是智谱 GLM 路由（`zai-coding-cn/glm-5.3-flash`），凭据是经网关 `/api/model-key` 下发给同事机的 `ZHIPU_API_KEY`。2026-10-14 用户裁定把产品切换为 `deepseek-flash`、思考强度 high、改用 DeepSeek 凭据。只改路由行会硬断每一台已部署的同事机：它们的本机服务拉取 `/api/model-key` 应答的任意密钥，组合仍解析 `ZHIPU_API_KEY`——裸换契约会让它们没有任何可用凭据。

## 决策

taolu-web 补丁重述三行：`llm-deepseek` 显式钉 `reasoningEffort: 'high'`（提供方默认已是 `high`，显式钉是为了让提供方侧默认值变更无法悄悄改变产品）；`agent-default-model` 改为 `deepseek-official/deepseek-flash`；`llm-pi-ai` 智谱行保留挂载作回滚路径。`packages/bundle/taolu-web/tests/entry-composition.spec.ts` 新增执行级断言，钉住四个入口经 `agentDefaultModel.currentSelection()` 解析出的默认路由。

`/api/model-key` 按双键过渡契约应答：无参调用返回 `ZHIPU_API_KEY`（切换前的同事机包继续可用）；`?name=DEEPSEEK_API_KEY` 返回 DeepSeek 密钥；网关不持有的名称应答 `503 KEY_NOT_CONFIGURED`；支持但未配置的名称同样应答 503。响应携带所应答的密钥名；`scripts/local-service-key.ts` 按名请求 `DEEPSEEK_API_KEY`，并把值写入返回名对应的 ref（`refs.DEEPSEEK_API_KEY`），已存在的 `refs.ZHIPU_API_KEY` 原样保留给回滚路由。`start-local.ps1` 改查 `refs.DEEPSEEK_API_KEY`；`start-taolu.ps1` 改告警新密钥，同时保留智谱告警作过渡提示。

回滚路径：把 `agent-default-model` 重述回 `zai-coding-cn/glm-5.3-flash`。智谱路由行与所有已存的 `refs.ZHIPU_API_KEY` 全程不动，回滚就是一行补丁，无凭据迁移。

## 考虑过的替代方案

**只改路由行。** 同事机会留着新组合从不读取的 `refs.ZHIPU_API_KEY`，且没有途径拉取 DeepSeek 密钥；首个会话即因缺凭据失败。

**让 `/api/model-key` 永远应答最新密钥。** 切换前的同事机包会把 DeepSeek 密钥写进它们写死的 `refs.ZHIPU_API_KEY` 名下，其智谱路由请求将以无效凭据失败——比缺失更糟，因为失败发生在一次看似成功的写入之后。

**删除智谱路由行。** 这会移除回滚路径并立即硬断切换前的同事机包；双键契约的存在正是为了在过渡期内让两者都存活。

## 影响

过渡期结束前沿网关持有并具名两份凭据；不再有切换前同事机包存续后，契约的无参分支可以退役。`storeKey` 新增凭据名参数，拉取模块与 `start-local.ps1` 内嵌的调用段随之同步改动。已运行过 `start-local.ps1` 的同事机下次启动会拉取 DeepSeek 密钥，因为存在性检查改查 `refs.DEEPSEEK_API_KEY`。全库探针在无 `DEEPSEEK_API_KEY` 时自跳过，并显式钉 `deepseek-official/deepseek-flash`。DEC-013（智谱默认口径）由架构师登记的新决策记录取代，冻结规格 P2/F8 为现行口径。
