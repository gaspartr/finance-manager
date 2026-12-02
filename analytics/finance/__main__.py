"""Command line: `python -m finance snapshot` and `python -m finance analytics`.

The repository is public, and so are the GitHub Actions logs: these commands
never print amounts, only what they did.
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
    commands.add_parser("analytics", help="rewrite the portfolio analytics tab in gestor")
    args = parser.parse_args(argv)

    try:
        settings = config.load_settings()
    except RuntimeError as exc:
        print(f"Can't start: {exc}", file=sys.stderr)
        return 2
    gateway = GspreadGateway(settings.spreadsheet_id, settings.service_account_info)

    day = today_in_gestor()

    if args.command == "snapshot":
        row = take_snapshot(gateway, day)
        if row is None:
            print(f"Skipped {day:%d/%m/%Y}: the portfolio value isn't a number yet (prices still loading).")
        else:
            print(f"Snapshot for {day:%d/%m/%Y} saved in row {row} of '{config.SNAPSHOT_SHEET}'.")
        return 0

    if args.command == "analytics":
        from .analytics import update_analytics  # here, so the snapshot never depends on pandas
        counts = update_analytics(gateway, day)
        print(f"'{config.ANALYTICS_SHEET}' updated from {counts['snapshots']} snapshots: "
              f"{counts['months']} months, {counts['classes']} asset classes.")
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
