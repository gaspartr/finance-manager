"""Command line: `python -m finance snapshot`.

The repository is public, and so are the GitHub Actions logs: this script never
prints amounts, only what it did.
"""

from __future__ import annotations

import argparse
import sys

from . import config
from .sheets import GspreadGateway
from .snapshot import take_snapshot, today_in_gestor


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="finance", description="finance manager · Python tools for gestor")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("snapshot", help="save today's portfolio snapshot in gestor")
    args = parser.parse_args(argv)

    if args.command == "snapshot":
        try:
            settings = config.load_settings()
        except RuntimeError as exc:
            print(f"Can't start: {exc}", file=sys.stderr)
            return 2
        gateway = GspreadGateway(settings.spreadsheet_id, settings.service_account_info)
        day = today_in_gestor()
        row = take_snapshot(gateway, day)
        if row is None:
            print(f"Skipped {day:%d/%m/%Y}: the portfolio value isn't a number yet (prices still loading).")
        else:
            print(f"Snapshot for {day:%d/%m/%Y} saved in row {row} of '{config.SNAPSHOT_SHEET}'.")
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
