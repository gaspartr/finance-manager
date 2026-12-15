"""Daily snapshot of the investment portfolio.

Each run writes one row in "📸 portfolio history" (B:J):
    date | value (USD) | net invested (USD) | value (ARS) | exchange rate (ARS per USD)
    | MEP | CCL | crypto dollar | unpriced assets
and one row per asset held in "📸 asset history" (B:I):
    date | asset | class | quantity | price (USD) | value (USD) | net invested (USD) | status

If today already has rows, they are replaced (so running twice never duplicates).
This replaces the Apps Script function `guardarFoto`.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from . import config
from .dollar_rates import DollarRates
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
    rates: DollarRates | None = None
    unpriced: tuple[str, ...] = ()

    def as_row(self) -> list[Any]:
        """The cells B:J of the history sheet, in order ('' leaves a cell empty)."""
        rates = self.rates or DollarRates(None, None, None)
        return [
            to_serial(self.day),
            self.value_usd,
            self.invested_usd,
            *(blank_if_none(x) for x in (self.value_ars, self.fx_rate, rates.mep, rates.ccl, rates.crypto)),
            ", ".join(self.unpriced),
        ]


def blank_if_none(value: float | None) -> float | str:
    return "" if value is None else value


# --- The asset block of investments ---

OK, MANUAL, NO_PRICE, LOADING = "ok", "manual price", "no price", "loading"


@dataclass(frozen=True)
class Asset:
    """One asset held tonight. `price` and `value` are None when it has no price."""

    asset: str
    klass: str
    quantity: float
    price: float | None
    value: float | None
    invested: float | None
    status: str

    def as_row(self, day: date) -> list[Any]:
        """The cells B:I of the asset history."""
        return [to_serial(day), self.asset, self.klass, self.quantity, blank_if_none(self.price),
                blank_if_none(self.value), blank_if_none(self.invested), self.status]


def _is_header(row: list[Any]) -> bool:
    cells = [str(c).strip() for c in row]
    return bool(cells) and cells[0] == config.ASSET_LABELS["asset"] and config.ASSET_LABELS["quantity"] in cells


def _price_status(price: Any, manual: Any) -> str:
    """ok / manual price / no price, or loading for an error such as #N/A (GOOGLEFINANCE still busy)."""
    if as_number(price) is not None:
        return MANUAL if as_number(manual) is not None and abs(as_number(manual) - price) < 1e-9 else OK
    if isinstance(price, str) and (price.startswith("#") or price.strip().lower().startswith("loading")):
        return LOADING
    return NO_PRICE


def read_assets(grid: Grid) -> list[Asset]:
    """The assets with a quantity other than 0, read from the block whose header starts with "asset".

    Columns are found by their header, so Gaspo can add rows (and columns) by hand. The block
    ends at its "total" row, or at the first empty row. The class comes from the sheet: no
    ticker lists in the code.
    """
    start = next((i for i, row in enumerate(grid) if _is_header(row)), None)
    if start is None:
        raise MissingLabel(f"missing in {config.ASSETS_RANGE}: the asset block (a header row starting with 'asset')")
    header = [str(c).strip() for c in grid[start]]
    missing = [label for label in config.ASSET_LABELS.values() if label not in header]
    if missing:
        raise MissingLabel("missing in the asset block: " + ", ".join(f"'{label}'" for label in missing))
    col = {name: header.index(label) for name, label in config.ASSET_LABELS.items()}
    manual_col = header.index(config.MANUAL_PRICE_LABEL) if config.MANUAL_PRICE_LABEL in header else None

    assets = []
    for row in grid[start + 1:]:
        cell = lambda i: row[i] if i is not None and i < len(row) else ""  # noqa: E731 - rows come ragged
        name = str(cell(col["asset"])).strip()
        if name.lower() == "total" or not any(str(c).strip() for c in row):
            break
        quantity = as_number(cell(col["quantity"]))
        if not name or quantity is None or abs(quantity) < 1e-9:
            continue
        status = _price_status(cell(col["price"]), cell(manual_col))
        priced = status in (OK, MANUAL)
        assets.append(Asset(
            asset=name,
            klass=str(cell(col["class"])).strip(),
            quantity=quantity,
            price=as_number(cell(col["price"])) if priced else None,
            value=as_number(cell(col["value"])) if priced else None,
            invested=as_number(cell(col["invested"])),
            status=status,
        ))
    return assets


def asset_block_writes(dates: Grid, day: date, rows: Grid, first_row: int = config.FIRST_DATA_ROW) -> dict[str, Grid]:
    """Where to write the day's asset rows, and which old rows of that day to blank.

    `dates` is column B of the asset history from `first_row` down. The day's rows go right
    after the last row of any other day; every older row of the same day becomes blank. That
    makes a second run replace the first one exactly, even if it has fewer assets.
    """
    width = len(config.ASSET_HISTORY_HEADERS)
    blank = [""] * width

    def is_today(row: list[Any]) -> bool:
        return bool(row) and as_number(row[0]) is not None and int(row[0]) == to_serial(day)

    filled = [i for i, row in enumerate(dates) if row and row[0] not in ("", None)]
    today = [i for i in filled if is_today(dates[i])]
    others = [i for i in filled if i not in today]
    start = others[-1] + 1 if others else 0
    end = max([start + len(rows) - 1, *today])          # the block, plus old rows of the day below it
    if first_row + start + len(rows) - 1 > config.ASSET_HISTORY_LAST_ROW:
        raise HistoryFull(f"'{config.ASSET_SHEET}' is full (row {config.ASSET_HISTORY_LAST_ROW}): "
                          "raise ASSET_HISTORY_LAST_ROW in config.py and add rows to the tab")

    writes = {f"B{first_row + i}:I{first_row + i}": [blank] for i in today if i < start}
    if end >= start:
        block = [*rows, *[blank] * (end - start + 1 - len(rows))]
        writes[f"B{first_row + start}:I{first_row + end}"] = block
    return writes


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
    unpriced: int = 0        # assets held without a price
    mismatch: bool = False   # the assets don't add up to the total value (more than a cent apart)


def take_snapshot(gateway: SheetsGateway, day: date, rates: DollarRates | None = None) -> Saved | None:
    """Read gestor and write today's rows. None if prices aren't ready; ImpossibleValue if they make no sense.

    `rates` are the day's dollar rates (None if dolarapi.com failed: those cells stay empty).
    """
    # The tab must exist before it is read: reading a missing tab is an error for the whole batch.
    gateway.ensure_sheet(config.ASSET_SHEET, config.ASSET_HISTORY_LAST_ROW, 1 + len(config.ASSET_HISTORY_HEADERS))
    totals, fx, history, assets_grid, asset_dates = gateway.read([
        config.TOTALS_RANGE, config.FX_RANGE, config.HISTORY_RANGE, config.ASSETS_RANGE, config.ASSET_HISTORY_DATES])
    snapshot = build_snapshot(totals, fx, day)
    if snapshot is None:
        return None
    assets = read_assets(assets_grid)
    if any(a.status == LOADING for a in assets):  # a price still loading: wait, like an #N/A total
        return None
    unpriced = tuple(a.asset for a in assets if a.status == NO_PRICE)
    snapshot = replace(snapshot, rates=rates, unpriced=unpriced)
    jump = check(snapshot, previous_night(history, day))
    row = target_row(history, day)
    day_block = asset_block_writes(asset_dates, day, [a.as_row(day) for a in assets])

    # The details first: if the totals then fail, the next run rewrites both.
    gateway.write_blocks(config.ASSET_SHEET, {"B2:B3": config.ASSET_HISTORY_INTRO,
                                              "B5:I5": [config.ASSET_HISTORY_HEADERS], **day_block})
    gateway.set_number_formats(config.ASSET_SHEET, config.ASSET_FORMATS)
    gateway.write_blocks(config.SNAPSHOT_SHEET, {"G5:J5": [config.HISTORY_EXTRA_HEADERS],
                                                 f"B{row}:J{row}": [snapshot.as_row()]})
    gateway.set_number_formats(config.SNAPSHOT_SHEET, config.HISTORY_EXTRA_FORMATS)

    priced_sum = sum(a.value for a in assets if a.value is not None)
    mismatch = abs(priced_sum - snapshot.value_usd) > 0.01 + 1e-9
    return Saved(row, jump, len(unpriced), mismatch)
