"""Generate the behaviour-equivalence fixture for the TypeScript port.

The fixture records the answers of the ORIGINAL Python implementation, so
``../taxonomy.spec.ts`` asserts the port against the source of truth rather than
against a transcription of it. This script imports the original module in place
and never writes to that repository.

Regenerate from the repository root:

    py -3 packages/taolu/disease-taxonomy/tests/fixtures/generate_fixtures.py

The input domain is derived from the taxonomy itself, so it cannot drift from
the data: every canonical name, alias, related term, and excluded term is an
input to the synonym lookups. The identity and match-level cases cross every
canonical name with a representative alias, related term, and excluded term of
its own entry, which keeps every resolution and match branch reachable without
a fixture whose cost grows with the square of the whole vocabulary. Hand-written
inputs cover only the parsing branches (separators, parentheticals, whitespace,
and the empty string) that the taxonomy cannot enumerate.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import sys
from pathlib import Path

SOURCE_FILE = Path(r"D:\claude\GEOAI\disease_taxonomy.py")
OUTPUT = Path(__file__).resolve().parent / "equivalence.json"


def load_source():
    """Import the original module by path without touching the source repository."""
    if not SOURCE_FILE.is_file():
        raise SystemExit(f"generate_fixtures: source file is missing: {SOURCE_FILE}")
    spec = importlib.util.spec_from_file_location("geoai_disease_taxonomy", SOURCE_FILE)
    if spec is None or spec.loader is None:
        raise SystemExit(f"generate_fixtures: cannot load {SOURCE_FILE}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def taxonomy_strings(module) -> set[str]:
    """Every string the taxonomy mentions: canonical names, aliases, related, excluded."""
    found: set[str] = set()
    for family in module.DISEASE_FAMILIES.values():
        for canonical, info in family.items():
            found.add(canonical)
            found.update(info["aliases"])
            found.update(info["related_but_different"])
            found.update(info["excludes"])
    return found


def cross_product_domain(module) -> list[str]:
    """The strings the identity and match-level cases cross with each other.

    Every canonical name is present, plus one abbreviation-like alias, one
    CJK-bearing alias, one related term, and one excluded term from each entry,
    so both sides of every resolution a consumer can reach appear here.
    """
    core: set[str] = set()
    for family in module.DISEASE_FAMILIES.values():
        for canonical, info in family.items():
            core.add(canonical)
            aliases = list(info["aliases"])
            abbreviation_like = [a for a in aliases if a.isascii() and all(len(ch) == 1 for ch in a)]
            cjk_bearing = [a for a in aliases if any("\u4e00" <= ch <= "\u9fff" for ch in a)]
            core.update(sorted(abbreviation_like)[:1])
            core.update(sorted(cjk_bearing)[:1])
            core.update(info["related_but_different"][:1])
            core.update(info["excludes"][:1])
    core.update([
        "", "   ", "\t",
        "罕见未知疾病XYZ", "Unknown Disease", "not-a-disease", "糖尿病肾病",
        "RHEUMATOID ARTHRITIS", "  RA  ", "rheumatoid  arthritis", "关节炎",
        "类风湿关节炎、骨关节炎", "类风湿关节炎合并肺间质纤维化", "类风湿关节炎（RA）、骨关节炎（OA）",
        "Rheumatoid Arthritis, Osteoarthritis", "1型糖尿病;2型糖尿病", "2型糖尿病", "糖尿病",
        "骨关节炎（X）合并有Y", "A〇B、C㐀D",
    ])
    return sorted(core)


def split_cases() -> list[str]:
    """The parsing inputs the taxonomy cannot enumerate, one per separator branch."""
    return [
        "",
        "   ",
        "\t",
        "类风湿关节炎",
        "  类风湿关节炎 , 骨关节炎  ",
        "类风湿关节炎（RA）、骨关节炎（OA）",
        "类风湿关节炎(RA)、骨关节炎(OA)",
        "类风湿关节炎（类风湿性关节炎）",
        "1型糖尿病;2型糖尿病",
        "1型糖尿病；2型糖尿病",
        "Rheumatoid Arthritis, Osteoarthritis",
        "Rheumatoid Arthritis；Osteoarthritis",
        "类风湿关节炎、骨关节炎",
        "类风湿关节炎，骨关节炎",
        "类风湿关节炎/骨关节炎",
        "类风湿关节炎和骨关节炎",
        "类风湿关节炎及骨关节炎",
        "类风湿关节炎与骨关节炎",
        "类风湿关节炎合并骨关节炎",
        "类风湿关节炎伴骨关节炎",
        # 合并有 never matches: 合并 wins the alternation and leaves 有 attached.
        "骨关节炎（X）合并有Y",
        "类风湿关节炎（RA）合并肺间质纤维化",
        "非小细胞肺癌（NSCLC）、小细胞肺癌（SCLC）",
        "1型糖尿病;1型糖尿病",
        " (RA) ",
        "（）",
        "1型糖尿病;2型糖尿病;1型糖尿病",
        "高血压（HTN）",
        "糖尿病足(DF)(DFU)",
        # Characters outside the CJK range are neither CJK nor separators.
        "㐀型糖尿病",
        "〇型糖尿病",
        "A〇B、C㐀D",
    ]


def main():
    module = load_source()
    domain = sorted(taxonomy_strings(module) | {
        "", "   ", "\t",
        "罕见未知疾病XYZ", "Unknown Disease", "not-a-disease", "糖尿病肾病",
        "RHEUMATOID ARTHRITIS", "  RA  ", "rheumatoid  arthritis", "关节炎",
    })
    core = cross_product_domain(module)
    splits = split_cases()

    synonym_lists = [sorted(module._SYNONYM_MAP[name]) for name in sorted(module._SYNONYM_MAP)]
    synonym_lists.append([])
    match_texts = splits + core

    fixture = {
        "meta": {
            "sourcePath": str(SOURCE_FILE),
            "sourceSha256": hashlib.sha256(SOURCE_FILE.read_bytes()).hexdigest(),
            "pythonVersion": sys.version.split()[0],
            "generator": "packages/taolu/disease-taxonomy/tests/fixtures/generate_fixtures.py",
        },
        "constants": {
            "MATCH_NONE": module.MATCH_NONE,
            "MATCH_SECONDARY": module.MATCH_SECONDARY,
            "MATCH_PRIMARY": module.MATCH_PRIMARY,
            "MATCH_EXACT": module.MATCH_EXACT,
        },
        "familyCount": len(module.DISEASE_FAMILIES),
        "diseaseCount": sum(len(diseases) for diseases in module.DISEASE_FAMILIES.values()),
        "families": {
            family_name: {
                canonical: {
                    "aliases": list(info["aliases"]),
                    "related_but_different": list(info["related_but_different"]),
                    "excludes": list(info["excludes"]),
                }
                for canonical, info in diseases.items()
            }
            for family_name, diseases in module.DISEASE_FAMILIES.items()
        },
        "synonymDomain": domain,
        "crossProductDomain": core,
        "synonymLists": synonym_lists,
        "getSynonyms": [[name, module.get_synonyms(name)] for name in domain],
        "getExpandedSynonyms": [[name, module.get_expanded_synonyms(name)] for name in domain],
        "isSameDisease": [[a, b, module.is_same_disease(a, b)] for a in core for b in core],
        "splitDiseaseNames": [[text, module.split_disease_names(text)] for text in splits],
        "computeMatchLevel": [
            [text, synonyms, module.compute_match_level(text, synonyms)]
            for text in match_texts
            for synonyms in synonym_lists
        ],
    }

    OUTPUT.write_text(json.dumps(fixture, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    counts = {key: len(value) for key, value in fixture.items() if isinstance(value, list)}
    total = sum(counts.values())
    print(f"generate_fixtures: wrote {OUTPUT}")
    print(f"generate_fixtures: python {fixture['meta']['pythonVersion']}")
    print(f"generate_fixtures: source {SOURCE_FILE}")
    print(f"generate_fixtures: source sha256 {fixture['meta']['sourceSha256']}")
    print(f"generate_fixtures: families={fixture['familyCount']} diseases={fixture['diseaseCount']}")
    print(f"generate_fixtures: synonym domain={len(domain)} cross-product domain={len(core)} synonym lists={len(synonym_lists)}")
    for key, count in counts.items():
        print(f"generate_fixtures:   {key}: {count}")
    print(f"generate_fixtures: total cases={total}")


if __name__ == "__main__":
    main()
