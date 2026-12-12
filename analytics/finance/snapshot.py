"""Daily snapshot of the investment portfolio.

Each run writes one row in "📸 portfolio history":
    date | value (USD) | net invested (USD) | value (ARS) | exchange rate (ARS per USD)

If today already has a row, it is overwritten (so running twice never duplicates).
This replaces the Apps Script function `guardarFoto`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from . import config
from .sheets import Grid, SheetsGateway

SHEETS_EPOCH = date(1899, 12, 30)  # day 0 for Google Sheets dates
VALUE_LABEL = "value (USD)"
INVESTED_LABEL = "net invested (USD)"


def to_serial(day: date) -> int:
    """A date as Google Sheets stores it: days since 1899-12-30."""
    return (day - SHEETS_EPOCH).days


def from_serial(serial: float) -> date:
    """The opposite of `to_serial`."""
    return SHEETS_EPOCH + timedelta(days=int(serial))


def today_in_gestor(now: datetime | None = None) -> date:
    """Today's date in Buenos Aires, whatever the server's clock says."""
    now = now or datetime.now(tz=ZoneInfo(config.TIMEZONE))
    return now.astimezone(ZoneInfo(config.TIMEZONE)).date()


def _number(value: Any) -> float | None:
    """A real number, or None for text, empty cells and booleans."""
    if isinstance(value, bool):
        return None
    return float(value) if isinstance(value, (int, float)) else None


def parse_pairs(grid: Grid) -> dict[str, Any]:
    """Turn label / value rows into a dict, e.g. {'value (USD)': 1234.56, ...}."""
    pairs: dict[str, Any] = {}
    for row in grid:
        if len(row) >= 2 and isinstance(row[0], str) and row[0].strip():
            pairs[row[0].strip()] = row[1]
    return pairs


class MissingLabel(RuntimeError):
    """A total isn't in gestor under the name we look for: waiting won't fix it. Its message is safe to print."""


@dataclass(frozen=True)
class Snapshot:
    """One day of the portfolio."""

    day: date
    value_usd: float
    invested_usd: float
    value_ars: float | None
    fx_rate: float | None

    def as_row(self) -> list[Any]:
        """The cells B:F of the history sheet, in order ('' leaves a cell empty)."""
        return [
            to_serial(self.day),
            self.value_usd,
            self.invested_usd,
            "" if self.value_ars is None else self.value_ars,
            "" if self.fx_rate is None else self.fx_rate,
        ]


def build_snapshot(totals: Grid, fx: Grid, day: date) -> Snapshot | None:
    """Read the portfolio totals; None if the values aren't numbers yet.

    That happens while GOOGLEFINANCE is still loading (#N/A, "Loading..."): better
    to save nothing than to save a wrong value. A label that isn't there at all is
    another problem (it was renamed, or the block moved), so it raises MissingLabel.
    """
    pairs = parse_pairs(totals)
    missing = [label for label in (VALUE_LABEL, INVESTED_LABEL) if label not in pairs]
    if missing:
        raise MissingLabel("missing in " + config.TOTALS_RANGE + ": " + ", ".join(f"'{label}'" for label in missing))
    value = _number(pairs[VALUE_LABEL])
    invested = _number(pairs[INVESTED_LABEL])
    if value is None or invested is None:
        return None
    fx_rate = _number(fx[0][0]) if fx and fx[0] else None
    return Snapshot(day, value, invested, _number(pairs.get("value (ARS)")), fx_rate)


def target_row(dates: Grid, day: date, first_row: int = config.FIRST_DATA_ROW) -> int:
    """Which row to write: today's row if it exists, otherwise the first free one.

    `dates` is column B from `first_row` down (empty rows at the end are not
    returned by the API, so its length tells where the data ends).
    """
    filled = [i for i, row in enumerate(dates) if row and row[0] not in ("", None)]
    if not filled:
        return first_row
    last = filled[-1]
    last_value = dates[last][0]
    if isinstance(last_value, (int, float)) and from_serial(last_value) == day:
        return first_row + last  # overwrite today's snapshot
    return first_row + last + 1


def take_snapshot(gateway: SheetsGateway, day: date) -> int | None:
    """Read gestor, write today's row and return its number (None if prices aren't ready)."""
    totals, fx, dates = gateway.read([config.TOTALS_RANGE, config.FX_RANGE, config.HISTORY_DATES_RANGE])
    snapshot = build_snapshot(totals, fx, day)
    if snapshot is None:
        return None
    row = target_row(dates, day)
    gateway.write_row(config.SNAPSHOT_SHEET, row, "B", snapshot.as_row())
    return row
