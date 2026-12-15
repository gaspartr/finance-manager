"""Command line: `python -m finance snapshot` and `python -m finance analytics`.

The repository is public, and so are the GitHub Actions logs: these commands
never print amounts, only what they did. An error shows its type, not its text:
libraries may put the spreadsheet id or cell contents in it.

Exit code 0 means it was done; anything else turns the run red.
"""

from __future__ import annotations

import argparse
import sys
import time
from datetime import date

from . import config
from .dollar_rates import DollarRates, fetch_dollar_rates
from .sheets import GspreadGateway, SheetsGateway
from .snapshot import ImpossibleValue, MissingLabel, Saved, SnapshotError, take_snapshot, today_in_gestor

PRICE_RETRIES = 3       # after the first try
PRICE_WAIT_SECONDS = 60


def describe(exc: Exception) -> str:
    """An error for a public log: its type and, if Google answered, the HTTP code."""
    status = getattr(getattr(exc, "response", None), "status_code", None)
    return type(exc).__name__ + (f" (HTTP {status})" if status else "")


def snapshot_when_ready(gateway: SheetsGateway, day: date, rates: DollarRates | None = None) -> Saved | None:
    """Save the snapshot, waiting for prices that are still loading. None if they never load.

    An impossible value waits too: a formula may be showing a 0 while a price loads.
    """
    for attempt in range(PRICE_RETRIES + 1):
        if attempt:
            print(f"Prices still loading: retry {attempt} of {PRICE_RETRIES} in {PRICE_WAIT_SECONDS} s.", flush=True)
            time.sleep(PRICE_WAIT_SECONDS)
        try:
            saved = take_snapshot(gateway, day, rates)
        except ImpossibleValue:
            if attempt == PRICE_RETRIES:
                raise
            continue
        if saved is not None:
            return saved
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="finance", description="finance manager · Python tools for gestor")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("snapshot", help="save today's portfolio snapshot in gestor")
    commands.add_parser("analytics", help="rewrite the portfolio analytics tab in gestor")
    args = parser.parse_args(argv)

    try:
        settings = config.load_settings()
    except RuntimeError as exc:
        print(f"Can't start: {exc}", file=sys.stderr)
        return 2

    try:
        return run(args.command, GspreadGateway(settings.spreadsheet_id, settings.service_account_info))
    except MissingLabel as exc:  # our own message: names a label, never a value
        print(f"Error: {exc}. Was it renamed or moved in gestor?", file=sys.stderr)
    except SnapshotError as exc:
        print(f"Error: {exc}; nothing was saved.", file=sys.stderr)
    except Exception as exc:  # noqa: BLE001 - whatever it is, the public log gets only its type
        print(f"Error: {args.command} failed with {describe(exc)}.", file=sys.stderr)
    return 1


def run(command: str, gateway: SheetsGateway) -> int:
    """Do one command and return the exit code."""
    day = today_in_gestor()

    if command == "snapshot":
        rates = fetch_dollar_rates()  # once, before waiting for prices: they don't change in three minutes
        if rates is None:
            print("Warning: dolarapi.com didn't answer; MEP, CCL and crypto dollar left empty.")
        saved = snapshot_when_ready(gateway, day, rates)
        if saved is None:
            print(f"Error: the portfolio value for {day:%d/%m/%Y} isn't a number (prices still loading); "
                  "nothing was saved.", file=sys.stderr)
            return 1
        print(f"Snapshot for {day:%d/%m/%Y} saved in row {saved.row} of '{config.SNAPSHOT_SHEET}'.")
        if saved.jump:
            print(f"Check that row: '{config.ANALYTICS_SHEET}' says why.")
        if saved.unpriced:  # how many, never which ones or how much
            print(f"{saved.unpriced} asset{'s' if saved.unpriced > 1 else ''} without price.")
        if saved.mismatch:
            print(f"Warning: the assets in '{config.ASSET_SHEET}' don't add up to the portfolio value "
                  "(more than 1 cent apart). Saved anyway; check the asset block in investments.")
        return 0

    if command == "analytics":
        from .analytics import update_analytics  # here, so the snapshot never depends on pandas
        counts = update_analytics(gateway, day)
        print(f"'{config.ANALYTICS_SHEET}' updated from {counts['snapshots']} snapshots: "
              f"{counts['months']} months, {counts['classes']} asset classes.")
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
