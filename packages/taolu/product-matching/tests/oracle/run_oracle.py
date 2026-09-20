"""Oracle runner: records the Python implementation's output for the fixture profiles.

The upstream checkout `D:\claude\yunying` is read-only for this repository. The
zero-write protocol:

- invoke this script with ``PYTHONDONTWRITEBYTECODE=1`` so importing the
  upstream package never drops ``__pycache__`` into the source checkout;
- the script only reads upstream sources through ``sys.path`` injection and
  writes only ``tests/fixtures/oracle/expected.json`` in this package.

Usage (any working directory):

    $env:PYTHONDONTWRITEBYTECODE = "1"
    D:\claude\yunying\.venv\Scripts\python.exe tests/oracle/run_oracle.py

``tests/oracle.spec.ts`` then replays ``profiles.json`` through the TypeScript
port and asserts field-by-field equality against the recorded ``expected.json``
— CI never needs the upstream checkout or a Python interpreter.
"""

from __future__ import annotations

import json
import sys
from dataclasses import asdict
from pathlib import Path

YUNYING_ROOT = Path(r"D:\claude\yunying")
if str(YUNYING_ROOT) not in sys.path:
    sys.path.insert(0, str(YUNYING_ROOT))

from core.product_matcher import fund_path, match_products  # noqa: E402
from core.product_relevance import (  # noqa: E402
    product_relevance_reason,
    relevant_product_ids,
)
from core.report import ClientProfile  # noqa: E402

PACKAGE_ROOT = Path(__file__).resolve().parents[2]
FIXTURE_DIR = PACKAGE_ROOT / "tests" / "fixtures" / "oracle"

#: The catalogue ids a relevance reason is recorded for: the five customer-visible
#: products plus `xueqiu_tutor`, which exercises the generic fallback sentence.
REASON_PRODUCT_IDS = ("xueqiu", "xueqiu_tutor", "shuobo", "zhuoyue", "longmen", "linghang")


def main() -> int:
    """Record the oracle output for every fixture profile and write expected.json."""
    cases = json.loads((FIXTURE_DIR / "profiles.json").read_text(encoding="utf-8"))["profiles"]
    recorded = []
    for case in cases:
        profile = ClientProfile(**case["profile"])
        recorded.append(
            {
                "id": case["id"],
                "matches": [asdict(match) for match in match_products(profile)],
                "relevant_product_ids": list(relevant_product_ids(profile)),
                "relevance_reasons": {
                    product_id: product_relevance_reason(profile, product_id)
                    for product_id in REASON_PRODUCT_IDS
                },
                "fund_path": fund_path(profile),
            }
        )
    expected = {
        "meta": {
            "oracle": "D:/claude/yunying core.product_matcher + core.product_relevance via tests/oracle/run_oracle.py",
            "reason_product_ids": list(REASON_PRODUCT_IDS),
            "profile_count": len(recorded),
        },
        "profiles": recorded,
    }
    out_path = FIXTURE_DIR / "expected.json"
    out_path.write_text(json.dumps(expected, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out_path} with {len(recorded)} profiles")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
