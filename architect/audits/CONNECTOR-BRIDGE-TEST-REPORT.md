# CONNECTOR-BRIDGE-001 独立审查报告

- 审查人：test-glm-reviewer（独立只读会话，非实现者会话）
- 对象：packages/taolu/connector-bridge/（含 vendor/connector-core、vendor/connector-builtins）
- 方法：只读代码审查 + 运行测试 + 直接 execute 端到端验证；未修改任何源码/配置/预设

## 结论：可接受（附整改建议）

桥接层核心质量良好：ToolContext 适配完整且经引擎统一执行，命名冲突有明确消解策略，schema 窄化只放宽不收紧、原始 schema 仍由引擎 ajv 全量校验，错误/重试/超时/响应上限策略完备，凭据不落日志。测试与端到端验证全部通过。存在 1 个 P2 缺陷导出与 1 个 P2 测试政策缺口，均不阻断交付。

## 代码审查发现

### P2
1. **mountConnectors 是坏的死代码导出**（src/bridge.ts:109-110、src/index.ts:20）：调用 descriptorToTool(descriptor, config) 和 toolLocalName(descriptor) 漏传 moduleId 首参，运行时会产生错误工具名或异常；apply() 与全部测试都不走这条路径，12 个测试抓不到。建议修正签名或删除导出。
2. **默认组合无 REAL 组合测试**（packages/AGENTS.md 政策）：registration.spec.ts 用 fake registry/fake ctx；唯一走真实 Loader 的 probe.spec.ts 是 opt-in（TAOLU_CONNECTOR_PROBE=1），常态跳过。本次审查以直接 execute 端到端补位，但常态门禁缺这层证据。

### P3
1. **schema 窄化丢 anyOf/allOf 后节点退化为 {}**（src/schema.ts:21-54）：模型可见层可能放过非法参数，但原始 schema 由引擎每次 call 经 ajv 全量校验，只放宽模型侧提示、不放宽执行约束——设计正确。风险低。
2. **凭据缺失时行为依赖上游**（src/credentials.ts:16-18）：缺 OPSC_<KEY> 以 undefined 传入，报错由具体连接器决定，文案不统一。建议 README 注明。
3. **types.ts ConnectorToolContext 少声明引擎实际提供的方法**（src/types.ts:29-36）：缺 fetchJsonWithHeaders/postUrlEncodedText/rawFetch/redactDiagnosticText；运行时引擎都会供给，仅类型文档不完整。
4. **结果计数漂移**：实现者报 1564，本次实测 total=1410（ClinicalTrials.gov 线上漂移，非缺陷）；验收断言应用 total>0+NCT 格式，不用固定数字。
5. **package.json license=MIT 而捆绑代码为 Apache-2.0**：两个 vendor 目录各带 Apache-2.0 LICENSE，README 已声明；建议根 package.json 用组合表述（如 MIT AND Apache-2.0）。

### 逐项确认（无发现）
- **ToolContext 适配**：bridge 直接把 exec.signal 传给 vendor ParserEngine.call（src/bridge.ts:85），ctx 由引擎 makeContext 构造，fetchJson/fetchText/postJson/postForm/signal/credentials 全供；重试、单请求 30s 空闲超时、总 deadline、64MB 响应上限、429/5xx 退避（尊重 Retry-After 且不超总预算）都在引擎内实现（vendor/connector-core/dist/engine.js:125-241）；AbortSignal.any 级联，取消传播到流读取与重试等待。
- **命名冲突消解**：用模块 id（enabledConnectors key）而非 descriptor.connector 命名工具 taolu_<module>_<id>（src/bridge.ts:19-25），注释明确；'-'→'_'。
- **安全**：凭据 process.env → readCredentials → credentialKeys 白名单 → ctx.credentials，不进工具输出；引擎 redactUrl 剥 email/api_key 查询参数（engine.js:18-28），redactDiagnosticText 默认收敛 '[redacted]'。未发现泄露路径。
- **vendor 引用**：CJS 经 createRequire 加载（bridge.ts:11）；CONNECTOR_MODULES 20 模块与 vendor exports 一一对应且全部可加载（bridge.spec.ts 验证）；file: 依赖解析成功（测试运行为证）。

## 测试执行结果

| 命令 | 结果 | 退出码 |
|---|---|---|
| pnpm exec vitest run packages/taolu/connector-bridge | 12 passed, 1 skipped | 0 |
| pnpm exec vitest run packages/bundle/taolu-web/tests/entry-composition.spec.ts | 18/18 passed | 0 |

## 端到端验证结果

直接 execute `taolu_clinical_trials_search_trials({condition:'lung cancer', phase:['PHASE3'], count_total:true})`（不经模型，tsx loader 加载 src/bridge.ts）：
- ok:true，结果 JSON 6111 字符；count:10，total:1410（真实线上数据，含 next_page_token）
- 首条真实记录 NCT03924050（Toripalimab + Pemetrexed/Platinum III 期试验）
- 1410 vs 实现者报告的 1564 为时点漂移，验证通过。

## 未覆盖 / 建议后续

1. 其余 19 个模块未做真网调用（engine 策略共享，风险低）。
2. 整改 P2-1：删除或修正 mountConnectors（含 index.ts 摘除导出）。
3. 补默认启用的 REAL-composition 测试（Loader + 真实 tools registry + mock fetch），补 P2-2 缺口。
4. 未执行 typecheck/lint/build（超授权范围）；registration.spec 的 as never fake 掩盖 ctx 类型面。
5. package.json license 组合表述。
