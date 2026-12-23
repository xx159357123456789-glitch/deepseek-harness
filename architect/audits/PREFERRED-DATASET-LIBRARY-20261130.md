# 优选库离线建库独立验收

目标是将用户提供的分组JSON建成可查询、可保存最终采用方案的本机库。此文件只验收离线库，不将整体在线复核流程提前称为完成。

## 独立核对结果

主会话重新运行建库模块的7项行为测试，7通过、0失败、0跳过，exit 0。随后没有直接信任工位数据库，而是在主树运行相同导入器重新导入完整ZIP，并独立读回数据库。

| 项目 | 实际结果 |
| --- | ---: |
| 压缩包成员 | 4243 |
| JSON成员 | 4240 |
| 可解析JSON | 4240 |
| 无效JSON | 0 |
| 唯一GSE | 4240 |
| 重复GSE | 0 |
| GSM样本记录 | 337349 |
| 离线分组方案 | 8480 |
| 隔离项 | 0 |

这些是记录与格式核对，不是337349个独立生物学样本的确认，也不是4240个GSE的在线科学核验。

## 来源与存储

- 原始ZIP：`C:/Users/xiaozhan/Downloads/4000+json.zip`，保持不动。
- ZIP SHA-256：`8304b53fd4cb8be037c30ec532f38790c7a397383fea9590df7e68454afe06ed`。
- 本机数据库：`D:/sqtl/scheme-studio/data/dataset-preferred.sqlite`。
- 入库后、应用尚未写入核验或采用记录时，文件大小961810432字节，SHA-256为 `67cd59574c05fb436eb78fecdb049ee9ca04882137c1e043d28fed22e2d28b60`。
- SQLite只读 `PRAGMA quick_check` 为 `ok`。数据库后续写入真实核验和采用历史后哈希会改变，上述指纹不是永久版本承诺。
- 数据库及其WAL、SHM运行文件已通过本机 `.git/info/exclude` 排除，不提交大数据库或用户采用记录。不改动已有共享忽略规则。

## 真实读回

主会话确认数据集表4240条，核验记录0条，采用记录0条。以下真实条目均有2套离线分组，均为 `offline-import`，没有被标为文献支持或推荐：

| 数据集 | 样本记录 |
| --- | ---: |
| GSE19188 | 156 |
| GSE13213 | 117 |
| GSE31210 | 246 |
| GSE167363 | 12 |
| GSE13904 | 227 |

保留group、group_ab标签、GSM成员、原始样本属性、平台、PMID与原JSON文本。被引PMID列表不等于已经确认的复用文献。

## 实现与边界

额外隔离建库会话交付 `dataset-library.mjs`、`scripts/import-dataset-preferred.mjs` 和 `tests/dataset-library.spec.mjs`。主会话亲读了ZIP安全校验、参数化SQL、事务、采用历史幂等和源数据保留代码。

基础资料、在线核验记录和用户采用历史分表。重复导入不清空后两类记录。生成成功后才调用采用保存仍是集成层职责；单独数据库测试不能证明DOCX生成失败时不会被错误保存，须由后续路由和用户路径验收证明。

GSE31210的治疗/预后排除字段与GSE13904的时间标记矛盾均作为原属性保留。离线导入没有擅自替所有研究目标剔除这些样本。

本模块未逐条联网核验，不保证离线标注真实。整体功能的二级弹窗、文献核验、实际回填、生成与再次复用尚待集成和BrowserOS验收。

## 原始证据

相对 `D:/sqtl/scheme-studio/work/dataset-online-review-20261130/`：

- `main-library-tests.txt`。
- `main-preferred-import.json`。
- `main-preferred-readback.json`。
- `main-preferred-integrity.json`。

完整施工计划见 `architect/specs/dataset-online-review-and-preferred-plan-20261130.md`。没有提交、推送、外部发布或覆盖原始资料。
