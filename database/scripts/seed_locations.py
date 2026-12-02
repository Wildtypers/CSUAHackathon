"""Load SignalScout's canonical geographic seed using the runtime database role."""

import sys
from pathlib import Path

import psycopg

from backend.app.config import Settings
from backend.app.database.client import Database, DatabaseUnavailable, run_async

_SEED_SQL = Path(__file__).resolve().parents[2] / "supabase" / "seed.sql"


async def seed_locations() -> int:
    seed = _SEED_SQL.read_text(encoding="utf-8")
    async with Database(Settings()) as db, db.transaction() as connection:
        # Execute the fixed repository SQL without interpolating input or credentials.
        cursor = await connection.execute(seed, prepare=False)
        return cursor.rowcount


def main() -> int:
    try:
        count = run_async(seed_locations())
    except (OSError, UnicodeError):
        print("Could not read supabase/seed.sql.", file=sys.stderr)
        return 1
    except (DatabaseUnavailable, ValueError):
        print("Could not connect. Check the backend database configuration.", file=sys.stderr)
        return 1
    except psycopg.Error as error:
        print(f"Could not apply the geographic seed ({error.sqlstate or 'database error'}).", file=sys.stderr)
        return 1
    print(f"Seeded or updated {count} Bay Area geographic points.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
