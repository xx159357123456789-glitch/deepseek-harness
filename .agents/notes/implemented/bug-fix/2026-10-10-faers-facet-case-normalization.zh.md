# Agent Note：FAERS 分面查询按大写标签分组

状态：已实现

[English](2026-10-10-faers-facet-case-normalization.md) | 中文

## 问题

生产实例上 `disease` 模式对常见关键词必报 `INVALID_RESULT: FAERS indication buckets are duplicated`。FAERS 原始列是自由文本，同一术语带大小写变体——"Breast cancer"（114,214 份）与 "BREAST CANCER"（25,190 份）是两行——按原文分组会把重复标签交给记录校验器，撞它的大小写不敏感唯一规则。上游工作台当年按 `UPPER(...)` 分组，移植时丢了；`reaction` 模式经原始药名也有同样暴露面。

## 决定

四条分面语句——适应症、按 PT 查药、PT/SOC 两路（含带筛选变体）——统一改为对标签列 `UPPER(...)` 选取并分组，变体合并为一条、计数为两者之和。这是上游分组的复原，下游无需任何变动：标签唯一校验器保持原样。

## 后果

部署来源实测：`Breast cancer` 落定 33 个适应症桶，榜首 `BREAST CANCER` 139,404——恰是两个大小写变体之和；`Hypertension` 与 `headache`（reaction 模式）同样落定。分面标签自此大写呈现，与上游表格口径一致。

## 测试

`filters.spec.ts` 钉住每条分面语句含 `GROUP BY UPPER(`；`sql.spec.ts` 的 byte-stable 钉逐字节携带新文本；验收探针对真实数据库跑通三个模式。
