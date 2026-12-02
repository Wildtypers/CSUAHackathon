"""Model assumptions and service configuration.

Every physical assumption used by the Starlink weather model lives here so it
can be documented, reviewed, and changed in one place. See docs/methodology.md.
"""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# --- Model identity -------------------------------------------------------
MODEL_NAME = "starlink-rain-attenuation"
MODEL_VERSION = "0.2.0"

# --- Starlink link assumptions (ITU-R P.838-3 inputs) ----------------------
DOWNLINK_FREQUENCY_GHZ = 12.0
UPLINK_FREQUENCY_GHZ = 14.25
DEFAULT_ELEVATION_ANGLE_DEG = 45.0
POLARIZATION_TILT_DEG = 45.0

# --- Rain layer assumptions -----------------------------------------------
# Used when the forecast freezing level or ground elevation is unavailable.
FALLBACK_RAIN_LAYER_DEPTH_KM = 2.0
# ITU-R P.839-4: rain height h_R = h_0 + 0.36 km, where h_0 is the 0 °C
# isotherm height. We substitute the forecast freezing-level height for h_0.
RAIN_HEIGHT_OFFSET_KM = 0.36

# --- Cloud liquid water assumptions (ITU-R P.840-7) -----------------------
# Open-Meteo forecasts cloud cover fractions, not liquid water content. The
# hourly columnar liquid water is estimated as the P.840 climatological reduced
# liquid water exceeded CLOUD_EXCEEDANCE_PROBABILITY_PCT of an average year at
# the location, scaled by the forecast low/mid cloud cover fraction. This
# scaling is a SignalScout heuristic, not part of P.840.
CLOUD_EXCEEDANCE_PROBABILITY_PCT = 1.0
# P.840 evaluates the specific attenuation coefficient K_l at 0 °C.
CLOUD_TEMPERATURE_C = 0.0

# --- Provisional risk classification (score = rain signal power index) ----
# score >= minimum -> label. Scores below the last band are "High".
# Equivalent attenuation: 90 ≈ 0.46 dB, 80 ≈ 0.97 dB, 70 ≈ 1.55 dB, 55 ≈ 2.60 dB.
RISK_BANDS: tuple[tuple[float, str], ...] = (
    (90.0, "Excellent"),
    (80.0, "Good"),
    (70.0, "Moderate"),
    (55.0, "Elevated"),
)
HIGH_RISK_LABEL = "High"
UNKNOWN_RISK_LABEL = "Unknown"
# Hours scoring below this are reported as elevated-risk periods.
ELEVATED_RISK_THRESHOLD = 70.0

# --- Informational warning thresholds (never applied to the score) --------
THUNDERSTORM_WEATHER_CODES = frozenset({95, 96, 99})
INSTALLATION_WIND_WARNING_MPH = 25.0  # Beaufort 6 ("strong breeze") lower bound
FREEZING_TEMPERATURE_F = 32.0

# --- Geographic scope -----------------------------------------------------
# Supported regions: every point within MAX_RADIUS_MILES of one of these
# centers. San Francisco is the default region.
# Los Angeles reference point: City of Los Angeles biodiversity report, p. 14
# (https://sanitation.lacity.gov/cs/groups/public/documents/document/y250/mdi0/~edisp/cnt024743.pdf#page=14).
REGION_CENTERS: dict[str, tuple[float, float]] = {
    "san-francisco": (37.7749, -122.4194),
    "los-angeles": (34.0522, -118.2437),
}
DEFAULT_REGION = "san-francisco"
REGION_CENTER_LATITUDE, REGION_CENTER_LONGITUDE = REGION_CENTERS[DEFAULT_REGION]
MAX_RADIUS_MILES = 50.0
DEFAULT_GRID_RESOLUTION_MILES = 10.0
MIN_GRID_RESOLUTION_MILES = 5.0
MAX_GRID_RESOLUTION_MILES = 25.0
EARTH_RADIUS_MILES = 3958.8

# --- Forecast -------------------------------------------------------------
USER_TIME_ZONE = "America/Los_Angeles"
FORECAST_HOURS = 72
OPEN_METEO_FORECAST_URL = os.getenv(
    "OPEN_METEO_FORECAST_URL", "https://api.open-meteo.com/v1/forecast"
)
OPEN_METEO_HOURLY_VARIABLES: tuple[str, ...] = (
    "rain",
    "showers",
    "snowfall",
    "freezing_level_height",
    "weather_code",
    "precipitation_probability",
    "cloud_cover",
    "cloud_cover_low",
    "cloud_cover_mid",
    "temperature_2m",
    "relative_humidity_2m",
    "wind_speed_10m",
)
OPEN_METEO_BATCH_SIZE = 50
OPEN_METEO_TIMEOUT_SECONDS = 15.0
OPEN_METEO_MAX_CONCURRENT_BATCHES = 3

# --- Cache ----------------------------------------------------------------
WEATHER_CACHE_TTL_SECONDS = 30 * 60
# Cached forecasts up to this age may be served, flagged stale, if a refresh fails.
WEATHER_CACHE_STALE_MAX_SECONDS = 6 * 60 * 60
COORDINATE_CACHE_PRECISION = 4  # decimal degrees ≈ 11 m

# --- Candidate destinations -----------------------------------------------
CANDIDATE_LOCATIONS_PATH = Path(
    os.getenv(
        "CANDIDATE_LOCATIONS_PATH",
        str(REPO_ROOT / "frontend" / "src" / "data" / "californiaCampgrounds.json"),
    )
)

# --- HTTP -----------------------------------------------------------------
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]
