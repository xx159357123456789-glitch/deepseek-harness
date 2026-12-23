"""NHANES Step 2 分析配置 schema 与 config.yml 文本生成。

业务场景（spec: architect/specs/nhanes-step2-analysis-spec.md §2/§3，方案 B）：
Step 1 选定文献后，Step 2 弹窗四卡（研究人群 / 周期范围 / 抽样设计 / 输出指标）
固化为一份 config.yml，供 sql_gen（取数 SQL）与 r_gen（R 脚本项目包）共同消费。

仅 Python 标准库。MENKE_DEFAULT_CONFIG 为内嵌默认 fixture
（Menke 2015, PMID 26348752）；`python config_schema.py` 打印该 fixture 的
config.yml 文本。
"""

from __future__ import annotations

import sys

# 周期键全集（与 availability.json cycle_keys 对齐；此处为 schema 自校验副本）
CYCLE_KEYS = [
    "99-00", "01-02", "03-04", "05-06", "07-08",
    "09-10", "11-12", "13-14", "15-16", "17-18",
]

POPULATION_PRESETS = ("adults_20plus", "all_ages", "custom")
SUBGROUP_VARS = ("gender", "age_group", "race_ethnicity")

# design.base_weight 合法值：DEMO 全样本体检权重。FPG/OGTT 子样本权重
# （WTSAF2YR / WTSOG2YR）不进配置——由 availability.json 的 weight_col
# 字段派生（见 r_gen.py），避免两处事实来源。
BASE_WEIGHTS = ("WTMEC2YR",)


MENKE_DEFAULT_CONFIG = {
    "project": "nhanes-step2-menke-2015",
    "literature": {
        "id": "menke-2015",
        "pmid": "26348752",
        # 定义名与 literature.json 中 definitions[].name 一致
        "definitions": ["自报糖尿病", "未诊断·口径一（不含 2hPG）"],
    },
    "population": {
        "preset": "adults_20plus",
        "age_min": 20,
        "age_max": None,
        "exclude_pregnant": True,
        "custom_filter": None,
    },
    "cycles": list(CYCLE_KEYS),
    "design": {
        "base_weight": "WTMEC2YR",
        "weight_divisor": "cycles",
        "strata": "SDMVSTRA",
        "psu": "SDMVPSU",
        "nest": True,
    },
    "outputs": {
        "prevalence_ci": True,
        "trend_by_cycle": True,
        "subgroups": ["gender", "age_group", "race_ethnicity"],
        "trend_test": True,
    },
    "warehouse": {
        "driver": "duckdb",
        "path": "/home/admin/NHANES/warehouse/nhanes.duckdb",
        "read_only": True,
    },
}


def validate_config(cfg):
    """校验配置，返回错误列表（空列表 = 通过）。不抛异常，便于调用方汇总。"""
    errors = []

    def _req(obj, key, where):
        if key not in obj:
            errors.append(f"{where}.{key} 缺失")
        return key in obj

    for key in ("project", "literature", "population", "cycles", "design", "outputs", "warehouse"):
        _req(cfg, key, "config")

    lit = cfg.get("literature", {})
    if not isinstance(lit.get("id"), str) or not lit.get("id"):
        errors.append("literature.id 必须为非空字符串（literature.json 中的文献 id）")
    defs = lit.get("definitions")
    if not isinstance(defs, list) or not defs or not all(isinstance(d, str) and d for d in defs):
        errors.append("literature.definitions 必须为非空定义名列表")

    pop = cfg.get("population", {})
    preset = pop.get("preset")
    if preset not in POPULATION_PRESETS:
        errors.append(f"population.preset 必须为 {POPULATION_PRESETS} 之一，得到 {preset!r}")
    if preset == "adults_20plus":
        amin = pop.get("age_min")
        if not isinstance(amin, int) or amin < 0:
            errors.append("population.age_min 必须为非负整数（成人 20+ 口径）")
        amax = pop.get("age_max")
        if amax is not None and isinstance(amin, int) and amax <= amin:
            errors.append("population.age_max 必须大于 age_min")
    if preset == "custom" and not isinstance(pop.get("custom_filter"), str):
        errors.append('population.preset="custom" 需要population.custom_filter（SQL WHERE 片段）')
    if not isinstance(pop.get("exclude_pregnant"), bool):
        errors.append("population.exclude_pregnant 必须为布尔值")

    cycles = cfg.get("cycles")
    if cycles == "all":
        pass
    elif isinstance(cycles, list):
        bad = [c for c in cycles if c not in CYCLE_KEYS]
        if bad:
            errors.append(f"cycles 含未知周期键 {bad}（合法值: CYCLE_KEYS）")
    else:
        errors.append('cycles 必须为 "all" 或周期键列表')

    design = cfg.get("design", {})
    if design.get("base_weight") not in BASE_WEIGHTS:
        errors.append(f"design.base_weight 必须为 {BASE_WEIGHTS} 之一（子样本权重由 weight_col 派生，不进配置）")
    if design.get("weight_divisor") != "cycles":
        errors.append('design.weight_divisor 当前仅支持 "cycles"（跨周期合并权重=2年权重/周期数）')
    for key in ("strata", "psu"):
        if not isinstance(design.get(key), str) or not design.get(key):
            errors.append(f"design.{key} 必须为非空字符串")
    if not isinstance(design.get("nest"), bool):
        errors.append("design.nest 必须为布尔值")

    outs = cfg.get("outputs", {})
    for key in ("prevalence_ci", "trend_by_cycle", "trend_test"):
        if not isinstance(outs.get(key), bool):
            errors.append(f"outputs.{key} 必须为布尔值")
    subs = outs.get("subgroups")
    if not isinstance(subs, list) or not all(s in SUBGROUP_VARS for s in subs):
        errors.append(f"outputs.subgroups 必须为 {SUBGROUP_VARS} 的子列表")

    wh = cfg.get("warehouse", {})
    if wh.get("driver") != "duckdb":
        errors.append('warehouse.driver 当前仅支持 "duckdb"')
    if not isinstance(wh.get("path"), str) or not wh.get("path"):
        errors.append("warehouse.path 必须为非空字符串（DuckDB 库文件路径）")
    if not isinstance(wh.get("read_only"), bool):
        errors.append("warehouse.read_only 必须为布尔值（Step 2 只读试跑，必须 true）")

    return errors


def _yaml_scalar(v):
    if v is None:
        return "null"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if isinstance(v, (int, float)):
        return str(v)
    s = str(v).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{s}"'


def render_yaml(cfg):
    """把配置 dict 渲染为 config.yml 文本（块级风格，确定性输出，不依赖 PyYAML）。"""
    errors = validate_config(cfg)
    if errors:
        raise ValueError("配置校验失败: " + "; ".join(errors))

    def _emit(obj, indent):
        lines = []
        pad = "  " * indent
        for k, v in obj.items():
            if isinstance(v, dict):
                lines.append(f"{pad}{k}:")
                lines.extend(_emit(v, indent + 1))
            elif isinstance(v, list):
                if not v:
                    lines.append(f"{pad}{k}: []")
                else:
                    for item in v:
                        lines.append(f"{pad}  - {_yaml_scalar(item)}")
            else:
                lines.append(f"{pad}{k}: {_yaml_scalar(v)}")
        return lines

    header = [
        "# NHANES Step 2 分析配置（自动生成，勿手改）",
        "# 文献定义来自 Step 1：architect/launch/nhanes-step1/literature.json",
    ]
    return "\n".join(header + _emit(cfg, 0)) + "\n"


def main():
    print(render_yaml(MENKE_DEFAULT_CONFIG), end="")


if __name__ == "__main__":
    main()
