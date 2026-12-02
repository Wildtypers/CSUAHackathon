# SignalScout backend

FastAPI service that turns Open-Meteo hourly forecasts into weather-related
Starlink suitability scores using ITU-R P.838-3 rain attenuation. See
[`docs/methodology.md`](../docs/methodology.md) for equations, assumptions and
limitations.

## Run locally

From `backend/` (Python 3.11+):

```sh
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000
```

No API keys are needed. Endpoints: `GET /api/health`, `GET /api/connectivity`,
`GET /api/heatmap`, `POST /api/recommend`. Interactive docs are at
`http://localhost:8000/docs`.

## Configuration

Model assumptions live in `app/config.py`. Optional environment variables are listed
in `.env.example`.

## Tests

```sh
.venv/bin/python -m pytest
```

Unit tests mock Open-Meteo and need no network access.

## Layout

- `app/models/starlink/`: attenuation math and score classification (no I/O)
- `app/services/weather.py`: Open-Meteo requests, validation, batching and cache
- `app/services/prediction.py`: hourly predictions from parsed forecasts
- `app/services/geospatial.py`: distances, region checks, display grid, candidates
- `app/services/recommendation.py`: required-hours filtering and ranking
- `app/routes/api.py`: HTTP routes
- `app/schemas/connectivity.py`: Pydantic request and response schemas
