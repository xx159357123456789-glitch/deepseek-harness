# 网关 API 契约（全部客户端工具的统一调用接口）

## 设计原则

客户端工具**不含业务逻辑**，只做参数校验和结果透传。
所有数据查询、知识库检索、skill 内容**由网关提供**。

## 基础

- 网关地址由客户端 config 提供：`gatewayUrl`（必填，如 `http://192.168.90.77:3181`）
- 所有响应为 JSON
- 错误格式：`{ error: string, code: string }`

## 端点契约

### GET /api/version
```json
{ "version": "1.0.0", "modules": ["gbd","qa",...], "skills": ["nhanes.md",...] }
```

### GET /api/skills/:module
```json
{ "module": "nhanes", "content": "# NHANES 变量字典\n\n## 何时用\n..." }
```

### GET /api/nhanes/search?q=bp
```json
{
  "query": "bp",
  "matches": [{ "variable": "BPXSY1", "queue": "NHANES", "fields": {...} }],
  "totalMatches": 252,
  "dictionaryFields": ["所属 Category","数据模块","变量名称","变量简介-英文","变量详情-中文","变量详情-英文","变量针对的调查人群"],
  "limitations": ["..."]
}
```

### GET /api/mr/search?q=disease_name
```json
{
  "query": "breast cancer",
  "results": [{ "accession": "GCST...", "phenotype": "...", "population": "...", "sampleSize": 12345, "source": "UKB", "licenseStatus": "unknown", "file": "EBI.xlsx", "row": 123 }],
  "totalCatalogRows": 110644,
  "limitations": ["目录命中≠工具变量可用、≠样本重叠已核验、≠任何因果结论"]
}
```

### GET /api/netpharm/search?q=白芷
```json
{
  "query": "白芷",
  "nameLevel": { "sources": [{ "source": "TCMSP", "matched": true, "hasIngredientColumn": false, "hasTargetColumn": false }] },
  "targetLevel": { "sources": [], "ctd": { "matched": false, "targetCount": 0 } },
  "limitations": ["TCMSP 不含成分/靶点列，无法提供靶点证据"]
}
```

### POST /api/mimic/check
```json
// 请求
{ "diseaseIcd": "I21", "exposureCriteria": [...], "ageMin": 18, "ageMax": 90 }
// 响应
{
  "funnel": [{ "step": "initial", "count": 12345, "executed": true }, { "step": "age_filter", "count": 8000, "executed": true }],
  "fieldAvailability": { "labEvents": true, "prescriptions": false },
  "sourceSnapshot": { "database": "MIMIC-IV", "queryTime": "..." },
  "limitations": ["报告计数≠合格样本量"]
}
```

### GET /api/faers/search?q=drug_name
```json
{
  "query": "metformin",
  "drugMatches": [{ "drugName": "metformin", "reportCount": 12345 }],
  "limitations": ["报告数≠发生率≠因果"]
}
```

### GET /api/tcga/availability?q=BRCA
```json
{
  "query": "BRCA",
  "files: [{ "fileName": "乳腺浸润癌TCGA-BRCA.xlsx", "row_count": 1097, "fields": ["barcode","days_to_birth",...] }],
  "privacyStatus": "authorized_by_owner_privacy_classification_pending",
  "limitations": ["行数≠合格样本量", "只有临床字段"]
}
```

### GET /api/cohort/search?q=blood
```json
{
  "query": "blood",
  "matches": [{ "queue": "CLHLS", "variable": "...", "label": "...", "row": 123 }],
  "limitations": ["CHARLS 许可禁止商用", "CLHLS 暂无已核验证据"]
}
```

### GET /api/geo/gse/GSE31210
```json
{
  "gseId": "GSE31210", "totalSamples": 246, "groupingKey": "tissue",
  "groups": { "tumor": {"count": 123, "role": "disease"}, "normal": {"count": 123, "role": "control"} },
  "sourceUrl": "https://ftp.ncbi.nlm.nih.gov/...", "retrievedAt": "..."
}
```

### GET /api/gbd/check?q=糖尿病
```json
{
  "query": "糖尿病",
  "matched": true, "gbdEntry": { "cause": "...", "level": "..." },
  "pubmedVerification": { "count": 123, "sampleArticles": [...] },
  "limitations": ["GBD 分类表有记录 ≠ GBD 数据库中有该病的全部数据"]
}
```
