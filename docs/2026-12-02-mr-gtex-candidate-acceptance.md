# 7+转录组MR与GTEx候选验收记录

确切数字：正常专项/回归/保全为29/29、85/85、7/7，共121通过、0失败、0跳过；真实目录接口/资源检查9/9。BrowserOS与WPS累计29场景，28通过、1失败、0部分完成，其中真实目录页面新增3场景全部通过。
改动文件：独立候选21项，7修改、14新增，完整清单见下文；主检出未整合，现用服务未切换。本文是主会话验收文档，不包含在21项业务候选差量中。
未验证边界：原始UI请求体未直接捕获；真实模型、在线科学核验及原SQLite历史未验。390px主表单裁切是已知失败，不是已通过项。用户实例统一切换尚未执行。真实目录页面已补3/3，不能把本地检索降级当作模型通过。

## 当前结论

本机独立候选已实现用户批准的7+方案输入方式。MR通过弹窗选择两个不同结局。GTEx使用用户工作簿的48项组织明细，可多选。GEO独立回填。两份实际网页点击下载的Word已核预览、文件内容及本机WPS可见结果，替换后旧值消失。

**这不是现用版本已更新或整单结清声明。** 有限补丁仍留独立候选，不能直接热写主检出。已知两个活实例存在共享磁盘文件与启动缓存混用风险，整合须统一切换。

待验地址：<http://127.0.0.1:62462/>。这不是登记的用户入口8143，也不是云端生产。

## 授权与范围

- 批准来源为本会话展示完整弹窗版需求后，用户原话“执行”。
- 只处理7+转录组MR。其他5个同族模板未迁移，10+的38/48组织规则未擅自裁定。
- 不运行MR计算，不下载GWAS，不修改三张原始目录、用户工作簿或桌面样稿。
- 不外发科研资料，不发生真实模型调用或费用，不提交、推送或云端发布。
- 原需求与A1—A17依据：`D:/sqtl/docs/plans/2026-12-02-mr-modal-execution-approved.md`及其引用的调查计划。

## 用户可见结果

1. MR有独立弹窗。支持EBI、UK Biobank和FinnGen来源，按疾病英文名或编号检索。跨搜索、分页、来源保留草选。
2. 只有确认才回填。取消、关闭不改变此前确认值，重开恢复。UKB同一编号的female、male和both_sexes不能凑成两个结局，也不默默替换已选版本。
3. GTEx可搜索、多选、取消和去重。保留13个脑细分，不按大类合并。全血固定一次，deCODE原文保留。
4. MR、GEO、GTEx分别进入正确段落，不相互串填。生成前服务端按目录键重建规范值，不信任客户端篡改的显示文字。
5. 真实页面完成脑组织组合到Liver组合的替换。实际下载Word内的新值各一次，旧MR、旧GEO、旧脑组织均移除。

所有Word验收样稿使用合成方案输入。MR条目来自真实公开目录，但测试组合不代表科学推荐。两份样稿的GEO为明确标注的合成离线夹具，不可作为真实研究方案使用。

## 验收依据与证据

| 范围 | 结果 | 证据 |
|---|---|---|
| 正常MR/GTEx专项 | 29通过、0失败、0跳过 | focused-approved-004声明、回执与stdout |
| 普通GEO/无答疑/相邻功能回归 | 85通过、0失败、0跳过 | regression-approved-004声明、回执与stdout |
| 原表、原树及其他模板保全 | 7通过、0失败、0跳过 | preservation-approved-004声明、回执与stdout |
| 真实目录接口及运行资源 | 9通过、0失败、0跳过；7次HTTP均200 | real-geo-http-001声明、回执与原始证据 |
| 实际页面、点击下载与WPS | 26场景，25通过、1失败、0部分完成 | browser-acceptance/acceptance-final-004.json |
| 真实3285目录页面显示 | 新增3场景全部通过；真实MR检索、48项GTEx、GSE134347等30个真实GEO候选可见 | browser-acceptance/005-real-runtime-minimal-acceptance.json及3张原图；主会话已亲读，非接口替代 |

主会话已执行四组当前回执的verify，并核各组stdout原文。正常121与额外资源9分列，不当成浏览器场景数。没有跑完整仓库测试，也不把受影响范围的绿表述为全仓全绿。

主会话已亲读两组浏览器预览、首份3张WPS原图、第二份MR及GTEx原图（同屏包含独立GEO行）、健康390px MR及GEO复核确认原图。第二份负探针以旧值正对照及独立Word段落文本复核，未把一次字符串未命中当作唯一依据。WPS有缺字体提示，不保证其他环境分页一致。

真实目录页面最后一轮为3/3。实际显示30个候选，首项GSE134347具有精选来源、人血液及目录登记的病例/对照信息；并非合成GSE990000001/002。主会话已亲读真实MR检索、真实GEO结果及最后主表单3张原图。界面明确显示模型禁止后降级本地检索，未点击外链或确认分组。页面最后保留两项公开MR、全血加Liver，以及醒目标注“仅真实目录信息，未在线复核或确认分组”的GSE134347。没有在此轮生成新Word，前两份合成GEO Word不改称真实运行产物。

原始UI请求体未直接采集。组合一致性依据为真实表单、预览、实际下载、WPS和接口规范化测试，不能改写成已经抓到UI网络原文。

### A1—A17核对

| 项 | 当前判定 |
|---|---|
| A1 三来源及原始目录追溯 | 通过，限本机目录与既定英文名/编号检索 |
| A2 两个不同结局及必要性别分层 | 通过，含UKB同ID拒绝与保留已选身份 |
| A3 GTEx原表48项、脑细分与空大类保护 | 通过，不宣称官方全量范围 |
| A4 多组织、取消、全血及deCODE | 通过，双脑到肝组织已核同份实际点击Word |
| A5 三类输入不串填 | 通过，限已核候选及验收场景 |
| A6 目标模板GEO独立落点 | 通过，交互与Word使用明确合成GEO验收 |
| A7 普通路径保全、同族影响说明 | 通过专项保全；其他5个同族未迁移 |
| A8 BrowserOS/WPS同候选与如实回执 | 通过所列证据范围；手机主表单FAIL保留 |
| A9 原资料与既有脏成果保护 | 198个非秘密冻结文件保护；其他53项及模板保全 |
| A10 MR弹窗与元信息 | 通过；原表缺失元信息如实显示，不伪造 |
| A11 两项及跨检索保留 | 通过 |
| A12 确认、取消、关闭和重开事务 | 通过正常可见路径 |
| A13 GEO独立既有路径 | 合成交互与Word通过；真实3285目录接口及可见检索通过；原SQLite历史与在线分组不在本轮证据范围 |
| A14 GTEx多选贯穿生成 | 通过 |
| A15 错误反馈与修改后同步 | 通过已核场景；真实外网核验不在本次范围 |
| A16 正式回执、差量、保全与回滚材料 | 已交候选材料；尚未执行主树整合 |
| A17 原图、实际产物、来源与版本 | 本机候选证据已交，真实目录最后3图已核；用户实例统一切换及用户亲验未完成，不结整单 |

## 资源副本与实际消费者

| 资源 | 本轮角色与边界 |
|---|---|
| 旧工作台三张MR原始XLSX | 只读输入，目录规范化后运行，不依赖旧MR进程 |
| 用户GTEx工作簿 | 只读输入，48明细含13脑细分；不按空大类丢行 |
| 候选MR JSONL与GTEx JSON | EBI 96245、UKB 11912分层记录、FinnGen 2469；共110626记录 |
| D:/sqtl目标模板与manifest | 现用保护源，尚未落本轮差量 |
| 独立候选目标模板与manifest | 屏幕62462和Word验收实际读取的版本；仅目标7+迁移 |
| 原3250条精选JSONL | 保护原件，不覆盖；它不是3285条组合产物 |
| 独立3285条组合JSONL | 新监听显式读取，3285有效、3285唯一GSE、0坏行；SHA与已批准产物一致 |
| 原917MB SQLite及WAL/SHM | 独立的历史分组/核验/采纳库；本轮不打开、不复制、不写 |
| 新监听任务内SQLite缓存 | 每次新UUID目录中的独立缓存，初始为空；不冒充原历史库，也不承诺后续验证期间一直为空 |
| 两条合成GEO | 仅旧验收启动器；其监听已按授权释放，真实目录启动器不再注入它们 |
| 云端副本 | 本轮不检查或发布，不以历史相同SHA宣称当前云端已更新 |

真实目录监听PID为61064，后台任务`buypafqbx`。版本为v20261202-1，六个业务文件SHA与正常004及两组Word验收一致。进程仅在本次验收包装器中封锁模型和外网；产品默认行为未改。不能把本机离线检索当作真实模型或在线科学核验通过。

## 有限补丁与改动清单

候选根为 `D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/candidate/`。以下是相对于该根的21项，不是整个原脏工作树的文件数。

修改7项：

- architect/codemap.md
- assets/scheme/manifest.json
- assets/scheme/templates/孟德尔+转录组/7+ 转录组MR.docx
- scheme-studio/app.js
- scheme-studio/serve.mjs
- scheme-studio/styles.css
- scheme-studio/README.md

新增14项：

- scheme-studio/data/mr-catalog/coverage.json
- scheme-studio/data/mr-catalog/ebi.jsonl
- scheme-studio/data/mr-catalog/ukb.jsonl
- scheme-studio/data/mr-catalog/finngen.jsonl
- scheme-studio/data/mr-catalog/gtex.json
- scheme-studio/mr-catalog.mjs
- scheme-studio/mr-fields.js
- scheme-studio/mr-ui.js
- scheme-studio/scripts/build-mr-catalog.mjs
- scheme-studio/tests/mr-catalog.test.mjs
- scheme-studio/tests/mr-fields.test.mjs
- scheme-studio/tests/mr-preservation.test.mjs
- scheme-studio/tests/mr-routes.test.mjs
- scheme-studio/tests/mr-ui.test.mjs

有限补丁006为26849391字节。独立应用检查和应用均退出0，21份应用后SHA与候选全部一致；这不是已应用主树的证明。目标DOCX的28个ZIP部件只改word/document.xml，30段中只改必要的3段；其余53份模板字节和manifest其他53项语义保全。

主会话已亲读服务端来源白名单、分页边界、目录键核对、两个不同ID、GTEx合法目录及全血去重、生成前规范值覆盖等危险变更。UI目录文字使用textContent。新增普通解释注释未见；必要接口文档保留。功能地图只在候选同步。

## 未关闭的观察与安全边界

- 390px主表单横向裁切仍失败。静态基线已存在至少634px轨道压力，但实际868px的精确增量未知，不声称全是既有或全是本轮回归。健康MR/GEO弹窗可通过自身滚动操作，不等于主表单已修。
- GEO首行空、后续行有值时，预览有值而生成仍报缺项。已另卡登记，基线归属未知，没有借本轮静默改通用校验。
- 一项直接连续调用内部弹窗导出的探索失败仍存在。普通用户可达性尚未证明，也不宣称不可能。仅本任务新建诊断文件经明确续令逐字归档到outputs/exploration，原断言、失败日志及导入上下文保留；未skip、改弱或第三次重复运行。它不再被产品目录式测试自动发现。
- 初始任务快照误复制了潜在本地配置及缓存，任务内4份复制件已排除。纠正时未读取或再次哈希其内容，原件未改。不传播旧001/002配置指纹，也不宣称初始快照从未哈希。
- 8143与61435合计12个公开GET均200。61435有主源历史证据；8143对主树字节强匹配但物理根未唯一确认。启动缓存manifest与逐请求读盘可混版，因此不得直接热写主树。统一切换窗口尚未授权，现用实例及云端未切换。

相关任务卡分别为 `2026-12-02-sqtl-mr-mobile-form-overflow`、`2026-12-02-sqtl-geo-empty-first-row-generation-gate`、`2026-12-02-sqtl-mr-safe-user-instance-cutover`。

## 当前成果物地址

- 当前入口：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/CURRENT-DELIVERY.json
- 实现回执：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/implementation-receipt-005.json
- 有限补丁：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/candidate-limited-006.patch
- 应用证明：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/limited-diff-apply-proof-006.json
- 页面与Word回执：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/browser-acceptance/acceptance-final-004.json
- 当前累计47件证据索引：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/browser-acceptance/005-evidence-index.json
- 真实目录可见回执：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/browser-acceptance/005-real-runtime-minimal-acceptance.json
- 首份实际点击样稿：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/browser-acceptance/download-brain/BrowserOS-click-brain.docx
- 替换后实际点击样稿：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/browser-acceptance/download-liver/BrowserOS-click-liver.docx
- 真实目录运行交接：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/real-geo-runtime-handoff-001.json
- 活服务读盘影响：D:/pm/tasks/2026-12-02-sqtl-mr-catalog-gtex-multiselect/outputs/live-source-runtime-version-followup-004.json

## 本阶段收尾与复盘提案

本阶段只交候选及证据，保留page633和真实目录监听，不停持有者或后台任务，不把有限补丁写入共享活服务源目录。父任务保持未结，下一步是用户亲验与获得适当窗口后的统一切换；不重复请求功能设计批准，不自动发布。

证据一致性复核已做。所判通过落在实际界面、同份点击产物及WPS；供应链列出不同数据副本和屏幕消费者；旧值消失有正对照与第二方法复核。手机失败、原始请求体缺口和历史探索失败不洗绿，也不以未批准的无关重做扩大本轮范围。

复盘提案：以后让验收包装器在页头醒目标出“真实目录/合成夹具”和“模型是否开启”。这能减少来回确认数据来源。本轮未追加界面改动，若采纳须另行批准。
