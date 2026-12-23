# 离线 GEO 分组库工具

在安装了 openpyxl 的 Python 3 环境中运行：

```text
py -3 -I scheme-studio/scripts/build-geo-group-library.py --archive 输入.zip --output-dir 输出目录 --evidence-json 人工证据.json
```

`--evidence-json` 可省略。输入 ZIP 逐个读取 JSON，不解压。每个记录使用 `gse_id`、`group_info` 和 `platforms`；样本使用 `gsm`、`group**`、`group_ab**` 和 `platform_id`。分组按成员集合去重，原始记录和别名保存在 SQLite。

人工证据文件使用 `version: 1` 和 `reviewed` 数组。每条提供 `gse`、`species`、`tissue`、`seqType`、`platformIds`、`groups`、`pmid`、`paperTitle`、`doi`、`quote`、`sourceUrl`、`location`、`checkedAt`、`matchLevel`、`membersMatched`、`confirmedAnomalies` 和 `limitations`。`groups` 的每项含 `label` 与 `sampleIds`。`matchLevel` 可为 `direction_only`、`design_matched` 或 `members_matched`。仅后两者进入已核 Excel。程序只校验输入，不验证文献身份或科研结论。

输出目录包含 `分组证据库.sqlite`、`已核文献分组.xlsx`、`离线待核候选.xlsx` 和 `报告.json`。再次运行读取原 SQLite 中的证据并去重。旧证据若无法匹配新的来源，运行会报错并保留旧输出。同一成员分区的文献合并为一行，PMID 换行列出，原文列按篇记录摘录、位置和来源。PMID 单元格链接到第一篇 PubMed 页面，其他来源链接保留在原文列。待核表中的 PMID 和原文为空。备注只使用人工确认的异常。

待核表不列出已达到设计一致或成员一致的同 GSE、同成员分区候选。其他分区和仅有同方向证据的候选仍待核。数据库保留全部候选及别名。

候选摘要超过 Excel 单元格的 32767 字符限制时，工具从同一成员分区的原始别名中选最短且可完整容纳的标签方案。SQLite 中原方案和全部别名不变。报告的 `candidate_alias_fallbacks` 记录使用此替代的候选数。如果所有别名都超长，运行失败并保留旧输出。已核文献原文超长时也会失败，不截断原文。

报告中的输出 SHA-256 覆盖数据库和两份 Excel。运行先在输出目录生成临时文件，再逐文件替换；替换失败时尝试恢复原文件。多个文件不能作为一个原子事务跨进程崩溃恢复，请避免并发运行，并在异常退出后检查整套产物。

测试使用临时目录中的合成 ZIP、SQLite 和 Excel：

```text
py -3 -I -m unittest discover -s scheme-studio/tests -p test_geo_group_library.py
```
