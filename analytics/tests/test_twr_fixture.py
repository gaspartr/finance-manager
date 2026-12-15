"""The time-weighted return of performance.py against the cases the app is tested with too.

The app (index.html, window.ggCartera) computes the same return for the portfolio chart. Both
suites read tests/fixtures/twr-cases.json: change the formula on one side and the other fails.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from finance.performance import history_frame, time_weighted_return, with_returns
from finance.snapshot import to_serial

CASES = json.loads((Path(__file__).parent / "fixtures" / "twr-cases.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_twr_matches_the_shared_cases(case):
    grid = [[to_serial(date.fromisoformat(day)), value, invested] for day, value, invested in case["nights"]]
    twr = time_weighted_return(with_returns(history_frame(grid)))
    if case["twr"] is None:
        assert twr is None
    else:
        assert twr == pytest.approx(case["twr"], abs=1e-4)   # 0.01 percentage points
