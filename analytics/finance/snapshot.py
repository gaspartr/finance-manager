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


def as_number(value: Any) -> float | None:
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


class SnapshotError(RuntimeError):
    """Something we can explain. Its message is safe for a public log: it never has an amount."""


class MissingLabel(SnapshotError):
    """A total isn't in gestor under the name we look for: waiting won't fix it."""


class ImpossibleValue(SnapshotError):
    """The portfolio shows a value it can't have, such as 0 with money in it."""


class HistoryFull(SnapshotError):
    """No rows left in the history tab."""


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
    value = as_number(pairs[VALUE_LABEL])
    invested = as_number(pairs[INVESTED_LABEL])
    if value is None or invested is None:
        return None
    fx_rate = as_number(fx[0][0]) if fx and fx[0] else None
    return Snapshot(day, value, invested, as_number(pairs.get("value (ARS)")), fx_rate)


def target_row(dates: Grid, day: date, first_row: int = config.FIRST_DATA_ROW) -> int:
    """Which row to write: today's row if it exists, otherwise the first free one.

    Today's row is looked for everywhere, not only at the end: a wrong future date
    down there would otherwise add a new row on every run.
    `dates` starts with column B from `first_row` down (empty rows at the end are not
    returned by the API, so its length tells where the data ends).
    """
    filled = [i for i, row in enumerate(dates) if row and row[0] not in ("", None)]
    if not filled:
        return first_row
    today = [i for i in filled if as_number(dates[i][0]) is not None and int(dates[i][0]) == to_serial(day)]
    row = first_row + (today[-1] if today else filled[-1] + 1)
    if row > config.HISTORY_LAST_ROW:
        raise HistoryFull(f"'{config.SNAPSHOT_SHEET}' is full (row {config.HISTORY_LAST_ROW}): "
                          "raise HISTORY_LAST_ROW in config.py and add rows to the tab")
    return row


def previous_night(history: Grid, day: date) -> tuple[float, float] | None:
    """(value, net invested) of the latest snapshot before `day`, or None."""
    nights = [tuple(as_number(x) for x in row[:3]) for row in history if len(row) >= 3]
    earlier = [night for night in nights if None not in night and 0 < night[0] < to_serial(day)]
    return max(earlier, key=lambda night: night[0])[1:] if earlier else None


def check(snapshot: Snapshot, previous: tuple[float, float] | None) -> bool:
    """Raise ImpossibleValue for a value that can't be; return True for a big move worth a look.

    A 0 is fine if the portfolio was already empty or the money was taken out: net
    invested alone can't tell, because selling everything at a loss leaves it above 0.
    """
    value, invested = snapshot.value_usd, snapshot.invested_usd
    if value < 0:
        raise ImpossibleValue("the portfolio value is negative")
    if previous is None or previous[0] <= 0:
        if value == 0 and invested > 0 and previous is None:
            raise ImpossibleValue("the portfolio value is 0 with money invested")
        return False
    move = (value - (invested - previous[1])) / previous[0] - 1
    if value == 0 and move < -config.IMPOSSIBLE_MOVE:
        raise ImpossibleValue("the portfolio value is 0 and the money wasn't taken out")
    return abs(move) > config.BIG_MOVE + 1e-9


@dataclass(frozen=True)
class Saved:
    """Where tonight's snapshot went, and whether it moved so much that it deserves a look."""

    row: int
    jump: bool


def take_snapshot(gateway: SheetsGateway, day: date) -> Saved | None:
    """Read gestor and write today's row. None if prices aren't ready; ImpossibleValue if they make no sense."""
    totals, fx, history = gateway.read([config.TOTALS_RANGE, config.FX_RANGE, config.HISTORY_RANGE])
    snapshot = build_snapshot(totals, fx, day)
    if snapshot is None:
        return None
    jump = check(snapshot, previous_night(history, day))
    row = target_row(history, day)
    gateway.write_row(config.SNAPSHOT_SHEET, row, "B", snapshot.as_row())
    return Saved(row, jump)
