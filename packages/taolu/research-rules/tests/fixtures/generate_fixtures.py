"""Generate the behaviour-equivalence fixtures for the TypeScript port.

The fixtures record the answers of the ORIGINAL Python implementation, so
``../routes.spec.ts``, ``../screening.spec.ts``, and ``../redline.spec.ts``
assert the port against the source of truth rather than against a transcription
of it. This script imports the original modules in place, through ``sys.path``
only, and never writes to that repository.

Regenerate from the repository root:

    py -3 packages/taolu/research-rules/tests/fixtures/generate_fixtures.py

One file is written, ``equivalence.json``, with four top-level members:

``meta``
    SHA-256 of every source file the fixture was generated from.
``routes``
    Every field of all 14 routes, plus ``manual_requirements`` and
    ``regular_delivery_months``, as the YAML declares them.
``screening``
    ``classify_route``, ``filter_relevant_articles``, ``extract_query_phrases``,
    and the two route-set constants for a hand-written input set. The set
    covers every screening branch, every ``green_minimum`` boundary (one below,
    exactly at, one above), the database and non-database routes, and positive
    and negative cases for the primary-disease-context, route-usage, negation,
    and readable-abstract rules.
``redline``
    ``check_section`` and ``check_report_sections`` for narratives with a
    number in the facts, a number outside them, a partially matched
    multi-number narrative, a range, a list marker, and no number at all.

A mismatch against this fixture means the port is wrong. Fix the port.
"""

from __future__ import annotations

import hashlib
import importlib
import json
import platform
import sys
from pathlib import Path

SOURCE_ROOT = Path(r"D:\claude\yunying")
SOURCE_FILES = (
    SOURCE_ROOT / "config" / "snowball_routes.yaml",
    SOURCE_ROOT / "core" / "snowball_catalog.py",
    SOURCE_ROOT / "core" / "snowball_screening.py",
    SOURCE_ROOT / "core" / "redline.py",
)
OUTPUT_DIR = Path(__file__).resolve().parent


def load_sources():
    """Import the original ``core`` package without installing or copying it."""
    if not (SOURCE_ROOT / "core" / "__init__.py").is_file():
        raise SystemExit(f"generate_fixtures: source package is missing: {SOURCE_ROOT / 'core'}")
    # Prepend so `core.*` resolves to the read-only source checkout. The port's
    # own parent directory is never on the path, so no shadowing is possible.
    sys.path.insert(0, str(SOURCE_ROOT))
    screening = importlib.import_module("core.snowball_screening")
    redline = importlib.import_module("core.redline")
    report = importlib.import_module("core.report")
    catalog = importlib.import_module("core.snowball_catalog")
    return screening, redline, report, catalog


def source_digests() -> dict[str, str]:
    """SHA-256 of every source file the fixtures were generated from."""
    digests: dict[str, str] = {}
    for path in SOURCE_FILES:
        if not path.is_file():
            raise SystemExit(f"generate_fixtures: source file is missing: {path}")
        digests[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
    return digests


def write(name: str, payload: dict) -> None:
    """Write one fixture with a stable, diffable serialization."""
    target = OUTPUT_DIR / name
    target.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=False) + "\n",
        encoding="utf-8",
    )
    print(f"generate_fixtures: wrote {target.name} ({target.stat().st_size} bytes)")


# --------------------------------------------------------------------------- #
# Route catalogue
# --------------------------------------------------------------------------- #

ROUTE_FIELDS = ("name", "start_price_wan", "price_text", "evidence_query", "screening_rule", "green_minimum")


def routes_fixture(catalog, digests: dict[str, str]) -> dict:
    """Every route field, read from the YAML through the original loader."""
    raw = catalog._load_raw(str(catalog.CATALOG_PATH))  # noqa: SLF001 - the original's own reader
    declared = raw["routes"]
    routes = {}
    for route_id, route in declared.items():
        entry = {field: route[field] for field in ROUTE_FIELDS if field in route}
        entry["greenMinimumDeclared"] = "green_minimum" in route
        routes[route_id] = entry
    return {
        "meta": {
            "sourceDigests": digests,
            "pythonVersion": platform.python_version(),
            "routeCount": len(routes),
            "manualRequirementCount": len(raw["manual_requirements"]),
            "deliveryMonthCount": len(raw["regular_delivery_months"]),
        },
        "routes": routes,
        "routeIds": list(declared),
        "manualRequirements": raw["manual_requirements"],
        "regularDeliveryMonths": raw["regular_delivery_months"],
    }


# --------------------------------------------------------------------------- #
# Screening
# --------------------------------------------------------------------------- #

# Inputs are built from these named parts so every rule the port reimplements
# has at least one article that exercises it in isolation.
ARTICLES: dict[str, dict[str, str]] = {
    # -- primary-disease-context and route evidence -------------------------
    "R1_disease_title_geo_abstract": {
        "pmid": "10000001",
        "title": "DIFFUSE large B-cell lymphoma outcomes",
        "abstract": "We analysed GEO dataset GSE12345 and GSM987654 for the cohort.",
    },
    "R2_disease_title_gse_no_disease_in_abstract": {
        "pmid": "10000002",
        "title": "DIFFUSE glioma survival",
        "abstract": "Data came from GSE223344 covering 400 patients.",
    },
    "R3_disease_title_no_route": {
        "pmid": "10000003",
        "title": "DIFFUSE glioma survival",
        "abstract": "A retrospective review of 400 patients with no public dataset.",
    },
    "R4_route_no_disease_anywhere": {
        "pmid": "10000004",
        "title": "SEER trends in an unrelated malignancy",
        "abstract": "We analysed GEO dataset GSE556677.",
    },
    "R5_disease_late_in_long_abstract": {
        "pmid": "10000005",
        "title": "Pan-cancer atlas",
        "abstract": "TAILPARAGRAPH " + ("filler sentence. " * 60) + "DIFFUSE glioma is discussed. GSE778899 was used.",
    },
    "R6_disease_in_abstract_prefix": {
        "pmid": "10000006",
        "title": "Pan-cancer atlas",
        "abstract": "DIFFUSE glioma was analysed using GSE889900 and GSM112233.",
    },
    "R7_abstract_is_accession_only": {
        "pmid": "10000007",
        "title": "DIFFUSE glioma dataset release",
        "abstract": "GSE111111",
    },
    "R8_no_abstract": {"pmid": "10000008", "title": "DIFFUSE glioma dataset release", "abstract": ""},
    # -- single_cell needs both a method word and a repository word ----------
    "SC1_single_cell_both_terms": {
        "pmid": "10000011",
        "title": "DIFFUSE glioma single-cell landscape",
        "abstract": "We performed scRNA-seq and deposited data in GSE200001.",
    },
    "SC2_gse_without_method_word": {
        "pmid": "10000012",
        "title": "DIFFUSE glioma transcriptome",
        "abstract": "Data came from GSE200002, a bulk RNA-seq cohort.",
    },
    # -- database usage, positive and negated -------------------------------
    "DB1_mimic_using": {
        "pmid": "10000021",
        "title": "DIFFUSE sepsis in critical care",
        "abstract": "We analysed MIMIC-IV records of 12 000 admissions.",
    },
    "DB2_mimic_negated": {
        "pmid": "10000022",
        "title": "DIFFUSE sepsis in critical care",
        "abstract": "We did not analyse MIMIC-IV records; the study used a single-centre cohort.",
    },
    "DB3_mimic_background_only": {
        "pmid": "10000023",
        "title": "DIFFUSE sepsis in critical care",
        "abstract": "MIMIC is a widely used resource. Our cohort came from a single centre.",
    },
    "DB4_mimic_lowercase_word": {
        "pmid": "10000024",
        "title": "DIFFUSE sepsis in critical care",
        "abstract": "Patients mimic sepsis presentations, and we used a local registry.",
    },
    "DB5_nhanes_data_from": {
        "pmid": "10000025",
        "title": "DIFFUSE hypertension prevalence",
        "abstract": "Data from NHANES were analysed for 8 000 adults.",
    },
    "DB6_seer_surveillance_worded": {
        "pmid": "10000026",
        "title": "DIFFUSE melanoma incidence",
        "abstract": "We retrieved records from the Surveillance, Epidemiology, and End Results registry.",
    },
    "DB7_gbd_cohort_from": {
        "pmid": "10000027",
        "title": "DIFFUSE low back pain burden",
        "abstract": "Estimates came from GBD 2021 data.",
    },
    "DB8_faers_enrolled_in": {
        "pmid": "10000028",
        "title": "DIFFUSE hepatotoxicity signals",
        "abstract": "Cases enrolled in FAERS were screened for the drug.",
    },
    "DB9_usage_word_too_far": {
        "pmid": "10000029",
        "title": "DIFFUSE sepsis in critical care",
        "abstract": "We analysed the registry. " + ("filler sentence. " * 20) + "MIMIC is described in the supplement.",
    },
    # -- other routes -------------------------------------------------------
    "MR1_mendelian_randomization": {
        "pmid": "10000031",
        "title": "DIFFUSE glioma risk",
        "abstract": "A two-sample Mendelian randomization analysis was performed.",
    },
    "MR2_spelling_variant": {
        "pmid": "10000032",
        "title": "DIFFUSE glioma risk",
        "abstract": "We conducted Mendelian randomisation using summary statistics.",
    },
    "META1_clinical_cohort": {
        "pmid": "10000041",
        "title": "DIFFUSE glioma treatment",
        "abstract": "A randomized clinical trial in a prospective cohort.",
    },
    "BIB1_bibliometric": {
        "pmid": "10000051",
        "title": "DIFFUSE glioma bibliometric analysis",
        "abstract": "We performed a bibliometric and scientometric review.",
    },
    "NP1_network_pharmacology": {
        "pmid": "10000061",
        "title": "DIFFUSE glioma targets",
        "abstract": "Network pharmacology and enrichment analysis identified targets.",
    },
    "NT1_network_toxicology": {
        "pmid": "10000071",
        "title": "DIFFUSE hepatotoxicity mechanisms",
        "abstract": "Network toxicology with enrichment analysis was applied.",
    },
    "DTC1_extra_tail_article": {
        "pmid": "10000081",
        "title": "DIFFUSE glioma follow-up",
        "abstract": "Data came from GSE300001.",
    },
    "DTC2_extra_tail_article": {
        "pmid": "10000082",
        "title": "DIFFUSE glioma follow-up",
        "abstract": "Data came from GSE300002.",
    },
}

# (label, route_id, result count, article keys) — one entry per screening branch.
CLASSIFY_CASES: tuple[tuple[str, str, int, tuple[str, ...]], ...] = (
    # volume: green at the 300 threshold, yellow one below
    ("volume_yellow_just_below", "bibliometric", 299, ()),
    ("volume_green_exactly_at", "bibliometric", 300, ()),
    ("volume_green_above", "bibliometric", 301, ()),
    ("volume_green_zero_articles", "bibliometric", 5000, ()),
    # geo_gse: green on a GSE/GSM accession, yellow without one
    ("geo_gse_green_gse", "transcriptomics", 40, ("R1_disease_title_geo_abstract",)),
    ("geo_gse_green_gsm_only", "transcriptomics", 1, ("R6_disease_in_abstract_prefix",)),
    ("geo_gse_yellow_no_accession", "transcriptomics", 40, ("R3_disease_title_no_route",)),
    ("geo_gse_yellow_no_articles", "transcriptomics", 40, ()),
    ("geo_gse_single_cell_green", "single_cell", 12, ("SC1_single_cell_both_terms",)),
    ("geo_gse_single_cell_yellow_repository_only", "single_cell", 12, ("SC2_gse_without_method_word",)),
    ("geo_gse_spatial_no_terms_yellow", "spatial_transcriptomics", 7, ("R1_disease_title_geo_abstract",)),
    # direct_literature at the default threshold of 1
    ("direct_default_yellow_zero_count", "network_pharmacology", 0, ()),
    ("direct_default_green_one", "meta", 1, ("META1_clinical_cohort",)),
    ("direct_default_green_exactly_at", "meta", 3, ("META1_clinical_cohort",)),
    ("direct_default_green_many", "meta", 91, ("META1_clinical_cohort",)),
    # direct_literature at an explicit threshold of 3
    ("direct_three_yellow_count_zero", "mr", 0, ()),
    ("direct_three_yellow_just_below", "mr", 2, ("MR1_mendelian_randomization",)),
    ("direct_three_green_exactly_at", "mr", 3, ("MR1_mendelian_randomization", "MR2_spelling_variant")),
    ("direct_three_green_above", "mr", 4, ("MR1_mendelian_randomization", "MR2_spelling_variant")),
    # database_literature at the default threshold of 1
    ("database_default_yellow_zero_count", "mimic", 0, ()),
    ("database_default_green_one", "mimic", 1, ("DB1_mimic_using",)),
    ("database_default_green_negated_still_counts", "mimic", 9, ("DB2_mimic_negated",)),
    ("database_default_green_data_from", "nhanes", 5, ("DB5_nhanes_data_from",)),
    ("database_default_green_lowercase_word", "nhanes", 4, ("DB4_mimic_lowercase_word",)),
    ("database_default_green_seer", "seer", 6, ("DB6_seer_surveillance_worded",)),
    ("database_default_green_gbd", "gbd", 8, ("DB7_gbd_cohort_from",)),
    ("database_default_green_faers", "faers", 2, ("DB8_faers_enrolled_in",)),
    ("database_default_green_clinical_ml", "clinical_ml", 3, ("DB1_mimic_using",)),
    ("database_default_green_no_articles", "clinical_ml", 3, ()),
    # duplicate_check always reports yellow
    ("duplicate_check_pharmacology", "network_pharmacology", 25, ("NP1_network_pharmacology",)),
    ("duplicate_check_toxicology_zero", "network_toxicology", 0, ()),
)

# (label, route_id, disease query, article keys) — one entry per filter rule.
FILTER_CASES: tuple[tuple[str, str, str, tuple[str, ...]], ...] = (
    ("quoted_query_matches_title_and_route", "transcriptomics", '"DIFFUSE"', ("R1_disease_title_geo_abstract",)),
    ("unquoted_query_falls_back_whole", "transcriptomics", "DIFFUSE glioma", ("R2_disease_title_gse_no_disease_in_abstract",)),
    ("empty_query_returns_empty", "transcriptomics", "", ("R1_disease_title_geo_abstract",)),
    ("blank_query_returns_empty", "transcriptomics", "   ", ("R1_disease_title_geo_abstract",)),
    ("disease_absent_from_title_and_abstract", "transcriptomics", '"DIFFUSE"', ("R4_route_no_disease_anywhere",)),
    ("disease_only_before_the_600_char_cut", "transcriptomics", '"DIFFUSE"', ("R5_disease_late_in_long_abstract",)),
    ("disease_inside_the_abstract_prefix", "transcriptomics", '"DIFFUSE"', ("R6_disease_in_abstract_prefix",)),
    ("accession_only_abstract_rejected", "transcriptomics", '"DIFFUSE"', ("R7_abstract_is_accession_only",)),
    ("empty_abstract_rejected", "transcriptomics", '"DIFFUSE"', ("R8_no_abstract",)),
    ("route_term_absent", "transcriptomics", '"DIFFUSE"', ("R3_disease_title_no_route",)),
    ("single_cell_needs_method_and_repository", "single_cell", '"DIFFUSE"', ("SC1_single_cell_both_terms",)),
    ("single_cell_repository_without_method", "single_cell", '"DIFFUSE"', ("SC2_gse_without_method_word",)),
    ("database_route_requires_title_disease", "mimic", '"DIFFUSE"', ("DB1_mimic_using",)),
    ("database_route_negated_usage", "mimic", '"DIFFUSE"', ("DB2_mimic_negated",)),
    ("database_route_background_only", "mimic", '"DIFFUSE"', ("DB3_mimic_background_only",)),
    ("database_route_lowercase_homograph", "mimic", '"DIFFUSE"', ("DB4_mimic_lowercase_word",)),
    ("database_route_usage_word_too_far", "mimic", '"DIFFUSE"', ("DB9_usage_word_too_far",)),
    ("database_route_non_database_rule", "nhanes", '"DIFFUSE"', ("DB5_nhanes_data_from",)),
    ("mr_requires_title_disease", "mr", '"DIFFUSE"', ("MR1_mendelian_randomization",)),
    ("meta_route_evidence_terms", "meta", '"DIFFUSE"', ("META1_clinical_cohort",)),
    ("bibliometric_route_evidence_terms", "bibliometric", '"DIFFUSE"', ("BIB1_bibliometric",)),
    ("clinical_ml_is_a_database_route", "clinical_ml", '"DIFFUSE"', ("DB1_mimic_using",)),
    ("route_without_evidence_terms_is_open", "transcriptomics", '"DIFFUSE"', ("DTC1_extra_tail_article",)),
    ("first_five_articles_only", "transcriptomics", '"DIFFUSE"',
     ("R3_disease_title_no_route", "R3_disease_title_no_route", "R3_disease_title_no_route",
      "R3_disease_title_no_route", "R3_disease_title_no_route", "R1_disease_title_geo_abstract")),
    ("sixth_article_is_out_of_window", "transcriptomics", '"DIFFUSE"',
     ("R1_disease_title_geo_abstract", "R1_disease_title_geo_abstract", "R1_disease_title_geo_abstract",
      "R1_disease_title_geo_abstract", "R1_disease_title_geo_abstract", "SC1_single_cell_both_terms")),
)

EXTRACT_CASES: tuple[str, ...] = (
    'glioma AND "diffuse glioma" AND "glioma"',
    "",
    "   ",
    "glioma AND lymphoma",
    '""',
    '"  "',
    '"  spaced  " AND other',
    '"one" "two" "one"',
    'a "b" c "d"',
)


def build_result(articles_module, keys: tuple[str, ...], count: int):
    """One ``SearchResult`` with articles in the order the case names them.

    ``Article`` also declares ``journal`` and ``pubdate``, which no screening
    rule reads; they stay empty because the port's article input does not carry
    them either.
    """
    articles = [
        articles_module.Article(journal="", pubdate="", **ARTICLES[key])
        for key in keys
    ]
    return articles_module.SearchResult(query="fixture", count=count, articles=articles)


def screening_fixture(screening, catalog: dict, digests: dict[str, str]) -> dict:
    """Answers for classification, filtering, and phrase extraction."""
    pubmed = importlib.import_module("core.pubmed")
    classify = []
    for label, route_id, count, keys in CLASSIFY_CASES:
        result = build_result(pubmed, keys, count)
        verdict = screening.classify_route(route_id, result)
        classify.append({
            "label": label,
            "routeId": route_id,
            "count": count,
            "articles": [ARTICLES[key] for key in keys],
            "expected": {
                "routeId": verdict.route_id,
                "routeName": verdict.route_name,
                "status": verdict.status,
                "reason": verdict.reason,
                "count": verdict.count,
                "evidencePmids": list(verdict.evidence_pmids),
            },
        })

    filter_cases = []
    for label, route_id, query, keys in FILTER_CASES:
        result = build_result(pubmed, keys, len(keys))
        kept = screening.filter_relevant_articles(route_id, result, query)
        filter_cases.append({
            "label": label,
            "routeId": route_id,
            "diseaseQuery": query,
            "articles": [ARTICLES[key] for key in keys],
            "expectedPmids": [article.pmid for article in kept],
        })

    extract_cases = []
    for query in EXTRACT_CASES:
        extract_cases.append({"query": query, "expected": list(screening.extract_query_phrases(query))})

    unknown_rule = "no_such_screening_rule"
    original_rule = catalog["meta"]["screening_rule"]
    catalog["meta"]["screening_rule"] = unknown_rule
    try:
        screening.classify_route("meta", build_result(pubmed, (), 1))
    except ValueError as error:
        unknown_message = str(error)
    else:  # pragma: no cover - the original always raises here
        raise SystemExit("generate_fixtures: the original accepted an unknown screening rule")
    finally:
        catalog["meta"]["screening_rule"] = original_rule

    return {
        "meta": {
            "sourceDigests": digests,
            "pythonVersion": platform.python_version(),
            "classifyCaseCount": len(classify),
            "filterCaseCount": len(filter_cases),
            "extractCaseCount": len(extract_cases),
        },
        "routeEvidenceTerms": {
            route_id: list(terms) for route_id, terms in sorted(screening.ROUTE_EVIDENCE_TERMS.items())
        },
        "databaseRoutes": sorted(screening._DATABASE_ROUTES),  # noqa: SLF001 - constant under test
        "titleDiseaseRoutes": sorted(screening._TITLE_DISEASE_ROUTES),  # noqa: SLF001 - constant under test
        "classify": classify,
        "filter": filter_cases,
        "extractQueryPhrases": extract_cases,
        "unknownRule": {"routeId": "meta", "rule": unknown_rule, "expectedMessage": unknown_message},
    }


# --------------------------------------------------------------------------- #
# Coverage assertions
# --------------------------------------------------------------------------- #

# Minimum number of classify cases per ``screening_rule`` value, and per
# ``green_minimum`` boundary position. A fixture that is empty or too thin to
# exercise a branch must fail here rather than pass as an equivalence proof.
MIN_CASES_PER_RULE = 3


def assert_coverage(screening, catalog: dict, classify: list[dict]) -> list[str]:
    """Fail unless every rule and boundary the port reimplements has cases.

    Returns the per-category counts so the run reports what it actually proved.
    """
    routes = catalog["routes"]
    by_rule: dict[str, int] = {}
    for case in classify:
        rule = routes[case["routeId"]].get("screening_rule", "")
        by_rule[rule] = by_rule.get(rule, 0) + 1

    declared_rules = sorted({
        rule for route in routes.values()
        if (rule := route.get("screening_rule"))
    })
    counts = [f"rule={rule}:{by_rule.get(rule, 0)}" for rule in declared_rules]
    for rule in declared_rules:
        if by_rule.get(rule, 0) < MIN_CASES_PER_RULE:
            raise SystemExit(
                f"generate_fixtures: screening_rule {rule!r} has "
                f"{by_rule.get(rule, 0)} classify cases, needs {MIN_CASES_PER_RULE}"
            )

    by_route: dict[str, list[int]] = {}
    for case in classify:
        by_route.setdefault(case["routeId"], []).append(case["count"])
    for route_id, route in routes.items():
        minimum = route.get("green_minimum")
        if minimum is None:
            continue
        counts_seen = by_route.get(route_id, [])
        below = sum(1 for n in counts_seen if n < minimum)
        exactly = sum(1 for n in counts_seen if n == minimum)
        above = sum(1 for n in counts_seen if n > minimum)
        if not (below and exactly and above):
            raise SystemExit(
                f"generate_fixtures: green_minimum route {route_id!r} (threshold "
                f"{minimum}) needs cases below/exactly/above, got "
                f"{below}/{exactly}/{above}"
            )
        counts.append(
            f"green_minimum[{route_id}={minimum}]:below={below},at={exactly},above={above}"
        )

    database_routes = screening._DATABASE_ROUTES  # noqa: SLF001 - constant under test
    inside = sum(1 for case in classify if case["routeId"] in database_routes)
    outside = len(classify) - inside
    if not (inside and outside):
        raise SystemExit(
            f"generate_fixtures: classify cases need both _DATABASE_ROUTES members "
            f"and non-members, got inside={inside} outside={outside}"
        )
    counts.append(f"databaseRoutes:inside={inside},outside={outside}")

    return counts


def assert_filter_coverage(filter_cases: list[dict]) -> list[str]:
    """Fail unless the filter cases cover the article-level rules the port owns."""
    negated = ("did not analy", "does not analy", "without using", "not based on")
    negated_cases = [
        case for case in filter_cases
        if any(
            marker in f"{article.get('title', '')} {article.get('abstract', '')}".lower()
            for article in case["articles"]
            for marker in negated
        )
    ]
    if not negated_cases:
        raise SystemExit("generate_fixtures: no _NEGATED_ROUTE_USAGE filter case")

    # The primary-disease-context rule is what separates a route kept by title
    # from one kept by abstract; both directions must appear.
    kept = [case for case in filter_cases if case["expectedPmids"]]
    dropped = [case for case in filter_cases if not case["expectedPmids"]]
    if not (kept and dropped):
        raise SystemExit(
            f"generate_fixtures: filter cases need kept and dropped articles, got "
            f"kept={len(kept)} dropped={len(dropped)}"
        )
    return [
        f"filter:kept={len(kept)},dropped={len(dropped)},negated={len(negated_cases)}"
    ]


def assert_redline_coverage(sections: list[dict]) -> list[str]:
    """Fail unless the red-line cases cover pass, fail, partial, and no-number."""
    labeled = {case["label"]: case for case in sections}
    required = {
        "number_present_in_facts": lambda c: not c["expected"],
        "number_absent_from_facts": lambda c: bool(c["expected"]),
        "multi_number_partial_hit": lambda c: not c["expected"],
        "no_number_at_all": lambda c: not c["expected"],
    }
    for label, predicate in required.items():
        case = labeled.get(label)
        if case is None:
            raise SystemExit(f"generate_fixtures: redline case {label!r} is missing")
        if not predicate(case):
            raise SystemExit(f"generate_fixtures: redline case {label!r} has the wrong verdict")
    return [f"redline:cases={len(sections)}"]


# --------------------------------------------------------------------------- #
# Red line
# --------------------------------------------------------------------------- #

REDLINE_CASES = (
    {
        "label": "number_present_in_facts",
        "key": "assessment",
        "missing": "",
        "narrative": "检索到 12 篇直接相关文献，其中 3 篇为随机对照试验。",
        "facts": [
            {"label": "文献数", "value": "12", "ref": "PMID:10000001"},
            {"label": "随机对照", "value": "3", "ref": ""},
        ],
    },
    {
        "label": "number_absent_from_facts",
        "key": "assessment",
        "missing": "",
        "narrative": "检索到 12 篇直接相关文献，其中 7 篇为随机对照试验。",
        "facts": [{"label": "文献数", "value": "12", "ref": ""}],
    },
    {
        "label": "multi_number_partial_hit",
        "key": "direction",
        "missing": "",
        "narrative": "IF 8.5 的期刊发表 45 篇，另有 2 篇在投。",
        "facts": [
            {"label": "2025IF", "value": "8.5", "ref": ""},
            {"label": "发文量", "value": "45", "ref": ""},
        ],
    },
    {
        "label": "no_number_at_all",
        "key": "notes",
        "missing": "",
        "narrative": "本报告仅基于公开数据检索结果，不含研究方案与成果承诺。",
        "facts": [{"label": "说明", "value": "无", "ref": ""}],
    },
    {
        "label": "range_in_facts",
        "key": "fund",
        "missing": "",
        "narrative": "目标区间为 8-16 个月。",
        "facts": [{"label": "周期", "value": "8-16", "ref": ""}],
    },
    {
        "label": "range_component_matches_fact",
        "key": "fund",
        "missing": "",
        "narrative": "目标区间为 8–16 个月。",
        "facts": [{"label": "周期", "value": "8", "ref": ""}],
    },
    {
        "label": "range_absent_from_facts",
        "key": "fund",
        "missing": "",
        "narrative": "目标区间为 8-16 个月。",
        "facts": [{"label": "周期", "value": "10", "ref": ""}],
    },
    {
        "label": "list_marker_skipped",
        "key": "action",
        "missing": "",
        "narrative": "1. 先确认研究问题\n2) 再确认数据可得性",
        "facts": [{"label": "步骤", "value": "无", "ref": ""}],
    },
    {
        "label": "inline_number_is_not_a_list_marker",
        "key": "action",
        "missing": "",
        "narrative": "共 2 个步骤。1. 先确认研究问题",
        "facts": [{"label": "步骤", "value": "无", "ref": ""}],
    },
    {
        "label": "label_carries_the_number",
        "key": "direction",
        "missing": "",
        "narrative": "该刊 2025 年影响因子为 8.5。",
        "facts": [{"label": "2025IF", "value": "8.5", "ref": ""}],
    },
    {
        "label": "missing_section_is_not_checked",
        "key": "assessment",
        "missing": "PubMed 检索无结果",
        "narrative": "本章节数据缺失，共 99 篇待补。",
        "facts": [],
    },
    {
        "label": "decimal_absent_from_facts",
        "key": "direction",
        "missing": "",
        "narrative": "影响因子 9.7。",
        "facts": [{"label": "2025IF", "value": "8.5", "ref": ""}],
    },
    {
        "label": "substring_match_counts_as_present",
        "key": "direction",
        "missing": "",
        "narrative": "影响因子 8。",
        "facts": [{"label": "2025IF", "value": "8.5", "ref": ""}],
    },
    {
        "label": "doi_and_pmid_style_numbers",
        "key": "main_product",
        "missing": "",
        "narrative": "见 PMID 10000001 与 10.1000/182。",
        "facts": [{"label": "PMID", "value": "10000001", "ref": ""}],
    },
)


def redline_fixture(redline, report, digests: dict[str, str]) -> dict:
    """Answers for single-section and whole-report red-line checks."""
    sections = []
    python_sections = []
    for case in REDLINE_CASES:
        facts = [report.Fact(label=f["label"], value=f["value"], source=report.FactSource.PUBMED, ref=f["ref"])
                 for f in case["facts"]]
        section = report.Section(key=case["key"], title=case["key"], facts=facts,
                                 narrative=case["narrative"], missing=case["missing"])
        python_sections.append(section)
        sections.append({
            "label": case["label"],
            "section": {
                "key": case["key"],
                "missing": case["missing"],
                "narrative": case["narrative"],
                "facts": case["facts"],
            },
            "expected": redline.check_section(section),
        })

    return {
        "meta": {
            "sourceDigests": digests,
            "pythonVersion": platform.python_version(),
            "sectionCaseCount": len(sections),
        },
        "numberPattern": redline.NUM_RE.pattern,
        "pmidPattern": redline.PMID_RE.pattern,
        "rangePattern": redline.RANGE_RE.pattern,
        "sections": sections,
        "report": {
            "sectionKeys": [section.key for section in python_sections],
            "expected": redline.check_report_sections(python_sections),
        },
    }


def main() -> None:
    """Regenerate the fixture from the read-only Python source."""
    screening, redline, report, catalog = load_sources()
    digests = source_digests()
    routes = catalog.load_snowball_catalog()
    screening_payload = screening_fixture(screening, routes, digests)
    redline_payload = redline_fixture(redline, report, digests)

    # Prove the fixture is broad enough before it is written; a thin fixture is
    # not an equivalence proof and must never reach disk.
    print("generate_fixtures: route catalogue")
    print(f"  routes={len(routes)} manual_requirements="
          f"{len(catalog._load_raw(str(catalog.CATALOG_PATH))['manual_requirements'])}")  # noqa: SLF001
    print("generate_fixtures: screening coverage")
    for line in assert_coverage(screening, {"routes": routes}, screening_payload["classify"]):
        print(f"  {line}")
    for line in assert_filter_coverage(screening_payload["filter"]):
        print(f"  {line}")
    print(f"  classify total={len(screening_payload['classify'])} "
          f"filter total={len(screening_payload['filter'])} "
          f"extract total={len(screening_payload['extractQueryPhrases'])}")
    print("generate_fixtures: redline coverage")
    for line in assert_redline_coverage(redline_payload["sections"]):
        print(f"  {line}")

    write("equivalence.json", {
        "meta": {
            "sourceDigests": digests,
            "pythonVersion": platform.python_version(),
            "generator": "tests/fixtures/generate_fixtures.py",
        },
        "routes": routes_fixture(catalog, digests),
        "screening": screening_payload,
        "redline": redline_payload,
    })


if __name__ == "__main__":
    main()
