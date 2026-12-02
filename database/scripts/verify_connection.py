"""Check the database connection and read access to the SignalScout schema."""

import sys

from pydantic import ValidationError

from backend.app.config import Settings
from backend.app.database.client import Database, DatabaseUnavailable, run_async


async def _check(settings: Settings) -> bool:
    async with Database(settings) as database:
        return await database.health_check()


def main() -> int:
    try:
        settings = Settings()
        available = run_async(_check(settings))
    except (DatabaseUnavailable, ValidationError):
        available = False
    if available:
        print("PostgreSQL connection and SignalScout schema access verified.")
        return 0

    print("Database unavailable. Check DATABASE_URL, grants, and migrations.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
