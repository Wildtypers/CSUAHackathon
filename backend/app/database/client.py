import asyncio
from collections.abc import AsyncIterator, Coroutine, Sequence
from contextlib import asynccontextmanager
from types import TracebackType
from typing import Any, Self, TypeVar

import psycopg
from psycopg import AsyncConnection
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import DictRow, dict_row
from psycopg_pool import AsyncConnectionPool, PoolClosed

from ..config import Settings

_Result = TypeVar("_Result")
DatabaseConnection = AsyncConnection[DictRow]


class DatabaseUnavailable(RuntimeError):
    """The database connection is unavailable or has not been configured."""


def selector_event_loop(*, use_subprocess: bool = False) -> asyncio.AbstractEventLoop:
    """Use a loop compatible with psycopg on Windows and with Uvicorn's loop factory."""
    return asyncio.SelectorEventLoop()


def run_async(coroutine: Coroutine[Any, Any, _Result]) -> _Result:
    with asyncio.Runner(loop_factory=selector_event_loop) as runner:
        return runner.run(coroutine)


class Database:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._pool: AsyncConnectionPool[DatabaseConnection] | None = None

    async def __aenter__(self) -> Self:
        database_url = self.settings.database_url
        if database_url is None:
            return self

        conninfo = database_url.get_secret_value()
        try:
            conninfo_to_dict(conninfo)
            pool = AsyncConnectionPool(
                conninfo=conninfo,
                kwargs={"row_factory": dict_row, "connect_timeout": 5},
                min_size=self.settings.database_pool_min_size,
                max_size=self.settings.database_pool_max_size,
                timeout=5,
                open=False,
            )
            await pool.open()
        except (psycopg.Error, ValueError):
            raise DatabaseUnavailable("Unable to initialize the PostgreSQL pool.") from None

        self._pool = pool
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_value: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        if self._pool is not None:
            await self._pool.close()
            self._pool = None

    @asynccontextmanager
    async def transaction(
        self, *, timeout: float | None = None
    ) -> AsyncIterator[DatabaseConnection]:
        if self._pool is None:
            raise DatabaseUnavailable("PostgreSQL is unavailable. Check DATABASE_URL.")

        try:
            async with self._pool.connection(timeout=timeout) as connection:
                yield connection
        except (psycopg.OperationalError, PoolClosed) as error:
            raise DatabaseUnavailable("The PostgreSQL operation could not complete.") from error

    async def fetch_all(self, query: str, params: Sequence[Any] = ()) -> list[DictRow]:
        async with self.transaction() as connection:
            return await (await connection.execute(query, params)).fetchall()

    async def health_check(self) -> bool:
        try:
            async with self.transaction(timeout=2) as connection:
                await connection.execute("SET LOCAL statement_timeout = '2s'")
                await connection.execute("SELECT 1 FROM signalscout.locations LIMIT 1")
        except (DatabaseUnavailable, psycopg.Error):
            return False
        return True
