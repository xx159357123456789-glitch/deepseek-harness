"""Oracle runner for the topic-recommendation TypeScript port.

Runs the upstream Python `RecommendationEngine` on a read-only copy of the
source sqlite to generate the fixture pair the oracle spec replays against the
TypeScript engine, and dumps sampled raw rows for the loader fidelity check.

Zero-write protocol (hard requirement — the source repo is read-only):

- Every Python invocation runs with ``PYTHONDONTWRITEBYTECODE=1`` in the
  environment, and this script sets ``sys.dont_write_bytecode = True`` before
  importing the source package, so no ``__pycache__`` is written anywhere.
- The sqlite database is copied to ``%TEMP%\\oracle-topic.sqlite3`` first and
  only the copy is opened (the engine's schema-init writes land on the copy).
- The only files this script writes inside the DSH repository are the fixture
  pair passed via ``gen --fixtures-dir``; ``dump-sample`` writes wherever the
  caller points ``--out`` (a temp path in normal use).

Usage::

    python run_oracle.py gen --fixtures-dir <dir> [--source-repo <dir>]
    python run_oracle.py dump-sample --out <file> [--source-repo <dir>]
                                      [--seed N] [--per-table N]

The venv python of the source repo (``<source-repo>/.venv/Scripts/python.exe``)
is the interpreter this script is meant to run under; it carries pydantic.
"""

import argparse
import json
import os
import platform
import random
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

# Prevent bytecode writes for every import made after this line, even when the
# caller forgot the environment variable.
sys.dont_write_bytecode = True

DEFAULT_SOURCE_REPO = r"D:\claude\yunying"
DEFAULT_SAMPLE_SEED = 20260915
DEFAULT_SAMPLE_PER_TABLE = 20
SQLITE_COPY_NAME = "oracle-topic.sqlite3"
REQUESTS_FORMAT = "dsh-taolu/oracle-requests@1"
EXPECTED_FORMAT = "dsh-taolu/oracle-expected@1"

# The seven data-quality flags the upstream request model accepts, in sorted
# order (the model sorts them anyway; keeping them sorted here makes the
# fixture diff-stable).
ALL_QUALITY_FLAGS = [
    "drug_study",
    "high_throughput",
    "human_data",
    "large_geo_cohort",
    "multiple_diseases",
    "pan_cancer",
    "prognosis_data",
]


def resolve_source_repo(args_value):
    """Return the source repo directory from the flag, env, or default."""
    return Path(args_value or os.environ.get("ORACLE_SOURCE_REPO") or DEFAULT_SOURCE_REPO)


def prepare_sqlite_copy(copy_path=None):
    """Copy the source sqlite to %TEMP% (or ``copy_path``) and return the copy path."""
    local_app_data = os.environ.get("LOCALAPPDATA")
    if not local_app_data:
        raise SystemExit("LOCALAPPDATA is not set; cannot locate the source sqlite")
    source = Path(local_app_data) / "BioTopicRecommender" / "topic-recommender.sqlite3"
    if not source.is_file():
        raise SystemExit(f"source sqlite not found: {source}")
    destination = Path(copy_path) if copy_path else Path(tempfile.gettempdir()) / SQLITE_COPY_NAME
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    return destination


def load_upstream(source_repo):
    """Import the upstream engine classes with sys.path pointing at the repo."""
    sys.path.insert(0, str(source_repo))
    from topic_recommender.database import CatalogDatabase
    from topic_recommender.models import RecommendationRequest
    from topic_recommender.recommendation import RecommendationEngine

    return CatalogDatabase, RecommendationRequest, RecommendationEngine


_EVIDENCE_RANKS = {"hold": 0, "candidate": 1, "approved": 2}


def live_route_ids_for(database, engine_class, disease):
    """Return the ids of active routes matching ``disease`` that carry data-quality requirements.

    On the current snapshot every approved-evidence disease also matches at
    least one zero-requirement route, so the upstream ``needs_data_confirmation``
    guidance is unreachable through the plain catalog. The engine's documented
    ``live_routes`` parameter (the upstream app passes a live list in
    feishu_live mode) makes the branch exercisable with real routes: the
    scenario passes only the requirement-carrying matches.
    """
    families = set()
    evidence_levels = {}
    for item in database.list_disease_evidence((disease,)):
        key = (item.disease, item.route_family)
        previous = evidence_levels.get(key, "hold")
        if _EVIDENCE_RANKS.get(item.evidence_level, 0) > _EVIDENCE_RANKS.get(previous, 0):
            evidence_levels[key] = item.evidence_level
    for (_, family), level in evidence_levels.items():
        if level == "approved":
            families.add(family)
    matching = [
        route
        for route in database.list_routes(active_only=True)
        if engine_class._base_route_families(route).issubset(families) and route.data_quality_requirements
    ]
    matching.sort(key=lambda route: (route.catalog_order or 0, route.source_record_id))
    return [route.source_record_id for route in matching]


def scenario_definitions():
    """Return the oracle scenarios: (name, request kwargs, formal_only).

    Coverage map (plan TR-A1): normal Top3 (1-2), no-evidence guidance (5),
    budget-tier matching (8-9), campaign/tie-priority ranking (1-2, 9),
    delisted-route exclusion (1: the inactive geo_bulk route competes there),
    MVP-test status (13), data-quality labeling (14-15), direction tag
    filtering (10-11), plus structured-mode guards (6-7) and multi-disease
    splitting (16).
    """
    return [
        (
            "top3_unstructured_full_flags",
            dict(
                department="呼吸科",
                disease="",
                intent="bioinformatics",
                target_if=None,
                data_quality_flags=list(ALL_QUALITY_FLAGS),
                customer_message="最近想推进一个课题，看看有什么合适的方案",
            ),
            False,
        ),
        (
            "top3_unstructured_target_if",
            dict(
                department="肿瘤科",
                disease="肺癌",
                intent="unspecified",
                target_if=5.0,
                data_quality_flags=list(ALL_QUALITY_FLAGS),
                customer_message="",
            ),
            False,
        ),
        (
            "no_disease_no_department",
            dict(
                department="",
                disease="",
                intent="unspecified",
                target_if=None,
                data_quality_flags=[],
                customer_message="",
            ),
            False,
        ),
        (
            "unknown_department",
            dict(
                department="不存在的科室",
                disease="",
                intent="unspecified",
                target_if=None,
                data_quality_flags=[],
                customer_message="",
            ),
            False,
        ),
        (
            "disease_without_approved_evidence",
            dict(
                department="产科",
                disease="前置胎盘",
                intent="unspecified",
                target_if=None,
                data_quality_flags=[],
                customer_message="",
            ),
            False,
        ),
        (
            "formal_budget_missing",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="unspecified",
                target_if=None,
                data_quality_flags=[],
                customer_message="",
            ),
            True,
        ),
        (
            "formal_budget_too_high",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="unspecified",
                target_if=None,
                budget_w=12.0,
                data_quality_flags=[],
                customer_message="",
            ),
            True,
        ),
        (
            "formal_budget_no_tier",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="unspecified",
                target_if=None,
                budget_w=0.5,
                data_quality_flags=[],
                customer_message="",
            ),
            True,
        ),
        (
            "formal_budget_top3",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="clinical",
                target_if=None,
                budget_w=4.5,
                has_own_data=False,
                data_quality_flags=[],
                customer_message="预算大概四万五",
            ),
            True,
        ),
        (
            "formal_direction_single_cell",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="unspecified",
                target_if=None,
                direction_hint="单细胞",
                budget_w=8.0,
                data_quality_flags=[],
                customer_message="希望做单细胞方向",
            ),
            True,
        ),
        (
            "formal_direction_no_match",
            dict(
                department="乳腺外科",
                disease="乳腺癌",
                intent="unspecified",
                target_if=None,
                direction_hint="孟德尔",
                budget_w=5.0,
                data_quality_flags=[],
                customer_message="",
            ),
            True,
        ),
        (
            "formal_target_if_band",
            dict(
                department="心内科",
                disease="心力衰竭",
                intent="unspecified",
                target_if=3.0,
                budget_w=6.0,
                data_quality_flags=[],
                customer_message="目标是3分左右",
            ),
            True,
        ),
        (
            "mvp_status_no_whitelist",
            dict(
                department="呼吸科",
                disease="肺癌",
                intent="unspecified",
                target_if=None,
                budget_w=5.0,
                mvp_only=True,
                mvp_route_type="single_drug_signal",
                study_drugs=["阿霉素"],
                comparison_drugs=[],
                target_event="",
                target_soc="",
                data_quality_flags=[],
                customer_message="",
            ),
            False,
        ),
        (
            "data_quality_missing_confirmation_live",
            dict(
                department="儿科",
                disease="戈谢病",
                intent="unspecified",
                target_if=None,
                data_quality_flags=[],
                customer_message="",
            ),
            False,
        ),
        (
            "data_quality_confirmed_top3",
            dict(
                department="儿科",
                disease="戈谢病",
                intent="unspecified",
                target_if=None,
                data_quality_flags=["drug_study"],
                customer_message="",
            ),
            False,
        ),
        (
            "multi_disease_split",
            dict(
                department="肿瘤科",
                disease="肺癌、结直肠癌",
                intent="unspecified",
                target_if=None,
                data_quality_flags=list(ALL_QUALITY_FLAGS),
                customer_message="",
            ),
            False,
        ),
    ]


def run_gen(fixtures_dir, source_repo, sqlite_copy=None):
    """Generate requests.json and expected.json by running the upstream engine."""
    catalog_database, request_model, engine_class = load_upstream(source_repo)
    copy_path = prepare_sqlite_copy(sqlite_copy)
    database = catalog_database(copy_path)
    engine = engine_class(database)

    meta = {
        "python": platform.python_version(),
        "source_repo": str(source_repo).replace("\\", "/"),
        "sqlite_copy": str(copy_path).replace("\\", "/"),
        "catalog_state_source": database.summary()["catalog_source"],
        "note": (
            "Generated by tests/oracle/run_oracle.py under PYTHONDONTWRITEBYTECODE=1 "
            "against a %TEMP% copy of the source sqlite; the source repo stays read-only."
        ),
    }

    scenarios = []
    results = []
    for name, request_kwargs, formal_only in scenario_definitions():
        request = request_model(**request_kwargs)
        payload = request.model_dump()
        entry = {"name": name, "formal_only": formal_only, "request": payload}
        live_routes = None
        if name == "data_quality_missing_confirmation_live":
            live_route_ids = live_route_ids_for(database, engine_class, request_kwargs["disease"])
            by_id = {route.source_record_id: route for route in database.list_routes(active_only=True)}
            live_routes = [by_id[record_id] for record_id in live_route_ids]
            entry["live_route_ids"] = live_route_ids
            print(f"{name}: live_routes={len(live_routes)} ids={live_route_ids}")
        scenarios.append(entry)
        result = engine.recommend(**payload, formal_only=formal_only, live_routes=live_routes)
        results.append({"name": name, "result": result.model_dump()})
        print(f"{name}: mode={result.mode} cards={len(result.cards)}")

    fixtures_dir = Path(fixtures_dir)
    fixtures_dir.mkdir(parents=True, exist_ok=True)
    requests_path = fixtures_dir / "requests.json"
    expected_path = fixtures_dir / "expected.json"
    requests_path.write_text(
        json.dumps({"format": REQUESTS_FORMAT, "meta": meta, "scenarios": scenarios}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    expected_path.write_text(
        json.dumps({"format": EXPECTED_FORMAT, "meta": meta, "results": results}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {requests_path}")
    print(f"wrote {expected_path}")


def dump_sample(out_path, source_repo, seed, per_table, sqlite_copy=None):
    """Dump deterministic sampled raw rows (with *_json columns decoded) as JSON."""
    del source_repo  # the sample reads the sqlite copy directly, no package import needed
    sqlite_copy = prepare_sqlite_copy(sqlite_copy)
    connection = sqlite3.connect(sqlite_copy)
    connection.row_factory = sqlite3.Row
    try:
        rng = random.Random(seed)
        dump = {"seed": seed, "per_table": per_table, "tables": {}}
        for table, order_by in (
            ("catalog_routes", "source_record_id"),
            ("disease_evidence", "disease, route_family, source, updated_at"),
            ("department_diseases", "department, disease, source, updated_at"),
        ):
            rows = [dict(row) for row in connection.execute(f"SELECT * FROM {table} ORDER BY {order_by}")]
            sampled = rng.sample(rows, per_table)
            if table == "catalog_routes":
                for row in sampled:
                    row["data_quality_requirements_json"] = json.loads(row["data_quality_requirements_json"])
                    row["route_tags_json"] = json.loads(row["route_tags_json"])
            dump["tables"][table] = sampled
            print(f"{table}: sampled {len(sampled)} of {len(rows)} rows (seed {seed})")
    finally:
        connection.close()
    Path(out_path).write_text(
        json.dumps(dump, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {out_path}")


def main():
    parser = argparse.ArgumentParser(description="Topic-recommendation oracle runner (zero-write protocol).")
    parser.add_argument("--source-repo", default=None, help="Upstream repo root (default: ORACLE_SOURCE_REPO or the known checkout).")
    subparsers = parser.add_subparsers(dest="command", required=True)
    gen_parser = subparsers.add_parser("gen", help="Generate requests.json/expected.json fixtures.")
    gen_parser.add_argument("--fixtures-dir", required=True, help="Fixture directory to write the pair into.")
    gen_parser.add_argument("--sqlite-copy", default=None, help="Where to place the read-only sqlite copy (default: %%TEMP%%/oracle-topic.sqlite3).")
    sample_parser = subparsers.add_parser("dump-sample", help="Dump sampled raw rows for loader fidelity checks.")
    sample_parser.add_argument("--out", required=True, help="Output JSON path (use a temp path).")
    sample_parser.add_argument("--seed", type=int, default=DEFAULT_SAMPLE_SEED)
    sample_parser.add_argument("--per-table", type=int, default=DEFAULT_SAMPLE_PER_TABLE)
    sample_parser.add_argument("--sqlite-copy", default=None, help="Where to place the read-only sqlite copy (default: %%TEMP%%/oracle-topic.sqlite3).")
    args = parser.parse_args()
    source_repo = resolve_source_repo(args.source_repo)
    if args.command == "gen":
        run_gen(args.fixtures_dir, source_repo, args.sqlite_copy)
    else:
        dump_sample(args.out, source_repo, args.seed, args.per_table, args.sqlite_copy)


if __name__ == "__main__":
    main()
