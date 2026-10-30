# NHANES-L2-S1-003 执行卡

状态：用户已确认 S1 全量补齐。本卡承接：11 个新发布分组的清单核对、下载入库、独立验收、v2.0.0 发布。002 已完成的 2017–2018 不重做。

【任务卡 NHANES-L2-S1-003 / M1'-M6'】
目标：补齐 11 个发布分组（1999-2000 至 2015-2016 十个常规周期 + 2017-March 2020 疫情前 P_ + August 2021-August 2023 _L）五大组件公开 XPT+HTM，与既有 133 表合并为 v2.0.0 并通过独立验收。
点位：复用 architect/launch/nhanes-layer2/ 全部代码（fetch-manifest 需扩展多周期解析）与云端 .venv；上游为各周期官方 datapage.aspx，下游为 releases/v2.0.0。
改这些：architect/launch/nhanes-layer2/{requirements.txt,cli.py,catalog.py,download.py,store.py,verify.py,tests/}；远端 /home/admin/NHANES 授权子目录。
禁改：账本外全部；已发布的 releases/v1.0.0/ 与 CURRENT（在 v2.0.0 验收通过前不动）；raw/ 既有 133 原件不覆盖；原服务与系统配置。
验收：新分组逐表 verify pass（严格模式）；全库（133 旧表+新表）verify 100% pass；独立测试员抽样核验+只读+重跑+隔离恢复；v2.0.0 发布后只读验证。
注意：早期周期路径/格式变体由 M1'-S1 清单核对暴露，不猜测；共享字典跨周期重复列出时按首次纳入去重并记录；磁盘余量 <10GB 立即停；RSS 预算 308465664B 不变；P_ 与 _J 重叠数据并存不合并。
计划全文：architect/plans/NHANES-L2-S1-003.json（注册后自读）。

## 分组与前置

M1'-S1（测试员只读）：逐周期抓取 datapage.aspx?Component=<五组件>&Cycle=<分组>，产出每分组 XPT/HTM 配对清单（格式同 MANIFEST.md），标注：撤回（Withdrawn）、受限、非 XPT、路径变体、与既有 133 的重复（共享字典）。父会话冻结新链接集合摘要。
后续：执行员扩展 fetch-manifest → 生成机器清单（含 is_reference 与 dedup 标记）→ 分批下载入库 → 全库 verify → 独立验收 → v2.0.0 发布切 CURRENT。
