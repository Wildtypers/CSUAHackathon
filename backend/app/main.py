"""SignalScout FastAPI application."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app import config
from app.routes.api import router
from app.services.weather import WeatherService


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    async with httpx.AsyncClient(
        timeout=config.OPEN_METEO_TIMEOUT_SECONDS,
        headers={"User-Agent": "SignalScout/0.1 (hackathon prototype)"},
    ) as client:
        app.state.weather = WeatherService(client)
        yield


def create_app() -> FastAPI:
    app = FastAPI(title="SignalScout API", version=config.MODEL_VERSION, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.CORS_ALLOWED_ORIGINS,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.include_router(router)
    return app


app = create_app()
