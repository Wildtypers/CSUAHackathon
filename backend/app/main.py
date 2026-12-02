from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request, Response, status
from pydantic import BaseModel

from .config import Settings
from .database.client import Database


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    async with Database(Settings()) as database:
        app.state.database = database
        yield


app = FastAPI(title="SignalScout API", lifespan=lifespan)


class HealthResponse(BaseModel):
    status: Literal["ok", "unavailable"]
    database: Literal["available", "unavailable"]


@app.get(
    "/api/health",
    responses={503: {"model": HealthResponse, "description": "Database unavailable"}},
)
async def health(request: Request, response: Response) -> HealthResponse:
    database: Database = request.app.state.database
    if await database.health_check():
        return HealthResponse(status="ok", database="available")

    response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return HealthResponse(status="unavailable", database="unavailable")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, loop="backend.app.database.client:selector_event_loop")
