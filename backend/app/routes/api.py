"""HTTP routes. Business logic lives in app.services and app.models."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request

from app import config
from app.schemas.connectivity import (
    ConnectivityResponse,
    Coordinate,
    HealthResponse,
    HeatmapCell,
    HeatmapResponse,
    RecommendRequest,
    RecommendResponse,
    RecommendWindow,
)
from app.services.geospatial import (
    distance_miles,
    forecast_grid,
    load_candidates,
    region_for,
    within_supported_region,
)
from app.services.prediction import forecast_source, model_info, predict_location
from app.services.recommendation import (
    RANKING_RULE,
    CandidateForecast,
    NoRequiredHoursError,
    rank_destinations,
)
from app.services.weather import WeatherService, coordinate_key

router = APIRouter(prefix="/api")


def weather_service(request: Request) -> WeatherService:
    return request.app.state.weather


@router.get("/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    return HealthResponse(
        status="ok",
        model_version=config.MODEL_VERSION,
        cached_locations=weather_service(request).cache_size,
        time=datetime.now(UTC),
    )


@router.get("/connectivity", response_model=ConnectivityResponse)
async def connectivity(
    request: Request,
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
) -> ConnectivityResponse:
    region = region_for(latitude, longitude)
    if region is None:
        raise HTTPException(
            status_code=422,
            detail=f"Coordinate is outside the supported regions ({config.MAX_RADIUS_MILES:.0f} mi "
            "from San Francisco or Los Angeles).",
        )
    key = coordinate_key(latitude, longitude)
    result = await weather_service(request).get_forecasts([key])
    forecast = result.forecasts.get(key)
    if forecast is None:
        raise HTTPException(status_code=503, detail=f"Weather forecast unavailable: {result.errors.get(key)}")
    return ConnectivityResponse(
        latitude=latitude,
        longitude=longitude,
        ground_elevation_m=forecast.ground_elevation_m,
        region=region,
        distance_from_region_center_miles=round(
            distance_miles(config.REGION_CENTERS[region], (latitude, longitude)), 2
        ),
        model=model_info(),
        forecast=forecast_source([forecast]),
        hourly=predict_location(forecast),
    )


@router.get("/heatmap", response_model=HeatmapResponse)
async def heatmap(
    request: Request,
    resolution_miles: float = Query(
        default=config.DEFAULT_GRID_RESOLUTION_MILES,
        ge=config.MIN_GRID_RESOLUTION_MILES,
        le=config.MAX_GRID_RESOLUTION_MILES,
    ),
    region: Literal["san-francisco", "los-angeles"] = config.DEFAULT_REGION,
) -> HeatmapResponse:
    center = config.REGION_CENTERS[region]
    grid = forecast_grid(center, config.MAX_RADIUS_MILES, resolution_miles)
    keys = [coordinate_key(point.latitude, point.longitude) for point in grid]
    result = await weather_service(request).get_forecasts(keys)
    if not result.forecasts:
        detail = next(iter(result.errors.values()), "no forecasts returned")
        raise HTTPException(status_code=503, detail=f"Weather forecast unavailable: {detail}")

    predictions = {key: predict_location(forecast) for key, forecast in result.forecasts.items()}
    times = sorted({hour.time for hourly in predictions.values() for hour in hourly})
    cells: list[HeatmapCell] = []
    for point, key in zip(grid, keys, strict=True):
        by_time = {hour.time: hour for hour in predictions.get(key, [])}
        hours = [by_time.get(time) for time in times]
        cells.append(HeatmapCell(
            id=point.id,
            latitude=point.latitude,
            longitude=point.longitude,
            polygon=list(point.polygon),
            available=key in predictions,
            error=result.errors.get(key),
            scores=[hour.score if hour else None for hour in hours],
            rain_rate_mm_per_h=[hour.rain_rate_mm_per_h if hour else None for hour in hours],
            precipitation_probability_pct=[
                hour.precipitation_probability_pct if hour else None for hour in hours
            ],
            cloud_cover_pct=[hour.cloud_cover_pct if hour else None for hour in hours],
        ))
    return HeatmapResponse(
        region=region,
        center=Coordinate(latitude=center[0], longitude=center[1]),
        radius_miles=config.MAX_RADIUS_MILES,
        resolution_miles=resolution_miles,
        times=times,
        model=model_info(),
        forecast=forecast_source(list(result.forecasts.values())),
        cells=cells,
    )


@router.post("/recommend", response_model=RecommendResponse)
async def recommend(request: Request, body: RecommendRequest) -> RecommendResponse:
    if not within_supported_region(body.start.latitude, body.start.longitude):
        raise HTTPException(status_code=422, detail="Starting location is outside the supported regions (San Francisco or Los Angeles).")
    origin = (body.start.latitude, body.start.longitude)
    candidates = [
        candidate for candidate in load_candidates()
        if distance_miles(origin, (candidate.latitude, candidate.longitude)) <= body.radius_miles
    ]
    keys = [coordinate_key(c.latitude, c.longitude) for c in candidates]
    result = await weather_service(request).get_forecasts(keys)
    if candidates and not result.forecasts:
        detail = next(iter(result.errors.values()), "no forecasts returned")
        raise HTTPException(status_code=503, detail=f"Weather forecast unavailable: {detail}")

    items = [
        CandidateForecast(
            candidate=candidate,
            hourly=predict_location(result.forecasts[key]) if key in result.forecasts else [],
            ground_elevation_m=result.forecasts[key].ground_elevation_m if key in result.forecasts else None,
            error=result.errors.get(key),
        )
        for candidate, key in zip(candidates, keys, strict=True)
    ]
    try:
        window, destinations = rank_destinations(items, body)
    except NoRequiredHoursError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return RecommendResponse(
        model=model_info(),
        forecast=forecast_source(list(result.forecasts.values())),
        window=RecommendWindow(
            start_date=body.start_date,
            end_date=body.end_date,
            start_hour=body.start_hour,
            end_hour=body.end_hour,
            time_zone=config.USER_TIME_ZONE,
            required_times=window,
        ),
        ranking_rule=RANKING_RULE,
        destinations=destinations,
    )
