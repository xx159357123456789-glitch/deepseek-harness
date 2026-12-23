# NHANES Step 1 调研模块（nhanes-step1）

Step 1 调研模块核心引擎：确认某疾病/指标在 NHANES 云端 DuckDB v2.0.0 中
「库里有 + 文献有」，以文献为单元输出可抄写的定义配置。规格见
[architect/specs/nhanes-step1-research-ui-spec.md](../../specs/nhanes-step1-research-ui-spec.md)。

## 文件

| 文件 | 职责 |
|---|---|
| `queries.py` | 指标可得性查询层：SSH 只读云端 DuckDB → `availability.json` |
| `literature.json` | 文献 fixture：糖尿病三文献（Menke 2015 / Selvin 2014 / ADA），静态输入契约 |
| `render.py` | 双契约渲染器：`availability.json` + `literature.json` → 弹窗双表 `render_output.html` |
| `test_render.py` | 离线断言（S1/S2/S3）：渲染产物 + schema，退出码 0 = 全绿 |
| `availability.json` | 查询产物（本次为云端实查真实数据） |
| `render_output.html` | 渲染产物 |

## 运行方式

```bash
# 1. 云端实查（SSH 只读，约 1-2 分钟，覆盖 availability.json）
python queries.py

# 2. 离线渲染 + 全部断言（不联网）
python test_render.py        # 退出码 0 = S1/S2/S3 全绿

# 仅离线 fixture（无云端时）
python queries.py --offline  # 用已核实基线写 availability.json，smoke 字段如实标注
```

依赖：python 3.11+ 标准库（ssh/base64/json/subprocess/pathlib）；云端 duckdb
在服务器 venv 内，本地不装。

## 冒烟结果（S4，2026-11-14 实跑）

**通过。** 云端实查（47.116.177.58，DuckDB v2.0.0 只读）：

- DIQ010 十周期非空合计 = **96,802**（基线 96,802，一致）
- 自报"是"（DIQ010=1）合计 = **6,807**（基线 6,807，一致）
- 全部五指标 × 十周期的 nn / weight_pos 与规格 §6 基线逐一核对零差异
  （含 LBXGLU 加权 20,078、LBXGLT 加权 15,473）

`availability.json` 的 `smoke` 字段记录本次核对结论。

### 实现过程中的云端事实（与预期不同处）

1. **DIQ 问卷表无 WTMEC2YR 列**（Binder 实测：候选绑定只有 `DIQ.SEQN`）——
   MEC 权重在 DEMO 表。查询脚本对每表先 `duckdb_columns()` 探测权重列，
   缺列则 `weight_pos=null`，与规格 §6 fixture（DIQ 系 weight_pos=null）一致。
2. **OGTT_J 表不存在**（17-18 无口服糖耐量文件）→ `LBXGLT` 按
   `from_cycle=05-06, to_cycle=15-16` 区间查询，实查确认 6/10。
3. **加权子样本口径**：`weight_pos` = 该表权重>0 的全体行（被抽中即计数，
   不要求指标非空）。该口径与规格 §6 的 LBXGLT 加权 15,473 精确一致；
   若加「指标非空」条件会得 13,829（错误口径）。
4. **SSH b64 载荷经 stdin 传输**：命令行参数方式（`echo <B64>`）在
   Windows→sshd 链路被截断（13,352 字符只剩 8,134），改为 stdin 管道
   （`base64 -d | python3 -`）后稳定。

### 如实标注

- render 图例中的 DIQ_J 值分布（1=893 · 2=7,816 · 3=184 · 9=4）与
  自报"是" 6,807 引自规格 §6（本会话早前实测），本次冒烟未重新查询分布。
- Menke 2015 / ADA 的全文摘录框为空（未取得全文原文引句，规格 §5 禁止
  无全文标摘录）；仅 Selvin 2014 有已核实全文摘录（Methods, p.518）。
- ADA PMID 显示"补录中"（规格 §7 待办）；IF 全部"未核验"。

## 验收状态

- S1 离线渲染断言：**全绿**（test_render.py 退出码 0）
- S2 部分周期 ⚠️ 联动：**通过**（Selvin LBXGLT ⚠️ 6/10，且徽章由
  cover∩exists 联动计算，无硬编码——测试含翻转验证）
- S3 schema 断言：**通过**（cycle_keys/五指标/cells/totals 行加总）
- S4 云端冒烟：**通过**（数字见上）
- S5 越界检查：由架构师执行
