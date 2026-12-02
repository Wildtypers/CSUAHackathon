from pathlib import Path
from typing import Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MAX_RADIUS_MILES = 50
MAX_FORECAST_HOURS = 72


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    database_url: SecretStr | None = None
    database_pool_min_size: int = Field(default=1, ge=0)
    database_pool_max_size: int = Field(default=5, ge=1)
    default_latitude: float = Field(default=37.7749, ge=-90, le=90)
    default_longitude: float = Field(default=-122.4194, ge=-180, le=180)
    max_radius_miles: float = Field(default=MAX_RADIUS_MILES, gt=0, le=MAX_RADIUS_MILES)
    grid_resolution_km: float = Field(default=5, gt=0, allow_inf_nan=False)
    forecast_hours: int = Field(default=MAX_FORECAST_HOURS, ge=1, le=MAX_FORECAST_HOURS)
    cache_ttl_seconds: int = Field(default=900, ge=1)
    forecast_retention_days: int = Field(default=7, ge=1)
    app_env: str = "development"

    @model_validator(mode="after")
    def validate_pool_bounds(self) -> Self:
        if self.database_pool_min_size > self.database_pool_max_size:
            raise ValueError("DATABASE_POOL_MIN_SIZE must be at most DATABASE_POOL_MAX_SIZE.")
        return self
