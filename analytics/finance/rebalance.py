"""How long until the portfolio is back on target, buying only with the monthly contribution.

It uses the same rule as the "buy this month" column of 💼 investments, so
Python and the spreadsheet never disagree about this month's purchases.
Prices are assumed flat: this answers "how long would my contributions alone
take?", it is not a forecast.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import pandas as pd

from .sheets import Grid


@dataclass(frozen=True)
class AssetClass:
    name: str
    target: float  # 0.60 means 60 %
    value: float   # USD


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def parse_classes(grid: Grid) -> list[AssetClass]:
    """Rows of asset class | target | value (USD), until the "total" row."""
    classes = []
    for row in grid:
        if not row or not isinstance(row[0], str) or not row[0].strip():
            continue
        name = row[0].strip()
        if name.lower() == "total":
            break
        target = row[1] if len(row) > 1 else None
        value = row[2] if len(row) > 2 else None
        if _is_number(target):
            classes.append(AssetClass(name, float(target), float(value) if _is_number(value) else 0.0))
    return classes


def plan_contribution(values: list[float], targets: list[float], contribution: float) -> list[float]:
    """Split one month's contribution exactly like the spreadsheet:

        shortfall = max(0, target × (portfolio + contribution) − current value)
        purchase  = contribution × shortfall / total shortfall

    If nothing is short, the contribution is split by target.
    """
    total_after = sum(values) + contribution
    shortfalls = [max(0.0, target * total_after - value) for value, target in zip(values, targets)]
    total_short = sum(shortfalls)
    if total_short == 0:
        return [contribution * target for target in targets]
    return [contribution * short / total_short for short in shortfalls]


def simulate(classes: list[AssetClass], contribution: float, months: int) -> pd.DataFrame:
    """Weight of each class month by month (row 0 = today), buying every month and never selling."""
    values = [c.value for c in classes]
    targets = [c.target for c in classes]
    path = []
    for _ in range(months + 1):
        total = sum(values)
        path.append([value / total if total else 0.0 for value in values])
        purchases = plan_contribution(values, targets, contribution)
        values = [value + bought for value, bought in zip(values, purchases)]
    return pd.DataFrame(path, columns=[c.name for c in classes])


def tolerance(target: float, absolute: float = 0.05, relative: float = 0.25) -> float:
    """The "5/25 rule": a class is on target if it's within 5 percentage points or
    25 % of its own target, whichever is smaller. A flat ±5 points would call a
    5 % target "on target" at 0 %."""
    return min(absolute, relative * target)


def horizon(classes: list[AssetClass], contribution: float, absolute: float = 0.05,
            relative: float = 0.25, max_months: int = 120) -> pd.DataFrame:
    """Per class: target, weight now, amount over target now, months until within the
    5/25 band, and weight in 12 months. `months` is NaN when it takes longer than `max_months`."""
    columns = ["target", "weight", "over_target", "months", "weight_12m"]
    if not classes:
        return pd.DataFrame(columns=columns)
    path = simulate(classes, contribution, max_months)
    targets = pd.Series({c.name: c.target for c in classes})
    band = targets.apply(tolerance, absolute=absolute, relative=relative)
    on_target = (path - targets).abs() <= band + 1e-9   # True/False for every month and class
    # idxmax() returns the first month that is True; where() blanks classes that never get there.
    months = on_target.idxmax().where(on_target.any())
    total = sum(c.value for c in classes)
    over = pd.Series({c.name: max(0.0, c.value - c.target * total) for c in classes})
    return pd.DataFrame({
        "target": targets,
        "weight": path.iloc[0],
        "over_target": over,
        "months": months,
        "weight_12m": path.iloc[min(12, max_months)],
    })[columns]
