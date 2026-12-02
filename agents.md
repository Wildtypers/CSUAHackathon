
# AGENTS.md

## 1. Project Overview

SignalScout is a geospatial connectivity intelligence
platform that helps users identify optimal geographic
locations based on their internet connectivity equipment.

The initial MVP focuses on Starlink-equipped users
in San Francisco and the surrounding Bay Area.

The long-term objective is to support multiple
connectivity technologies, including satellite internet,
cellular networks, and hybrid connectivity systems.

## 2. MVP Scope

### Geographic Scope

- San Francisco Bay Area
- Default center: 37.7749, -122.4194
- Maximum search radius: 50 miles
- Forecast horizon: 72 hours
- Forecast interval: 1 hour
- Timezone: America/Los_Angeles

### Core Features

- Interactive geographic map
- Weather-related Starlink suitability estimation
- Geographic connectivity risk overlay
- Hourly forecast timeline
- Custom coordinate analysis
- Location discovery and recommendations
- Location comparison
- Explainable environmental risk factors

### Out of Scope

Do not implement the following unless explicitly requested:

- Authentication
- Payment systems
- Cellular prediction
- AI chatbot
- Mobile native applications
- Real-time satellite tracking
- Campsite reservations
- Complex cloud infrastructure
- Machine learning infrastructure

Prioritize completing the core MVP.

## 3. Technology Stack

### Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS
- MapLibre GL JS
- OpenFreeMap
- Recharts
- Lucide React

### Backend

- Python
- FastAPI
- Pydantic
- HTTPX
- NumPy
- Pytest

### Data

- Open-Meteo weather API
- OpenStreetMap geographic data
- OpenFreeMap basemaps
- Local JSON and GeoJSON datasets

Do not introduce a database unless explicitly required.

## 4. Repository Architecture

SignalScout/
  frontend/
    src/
      app/
      components/
      hooks/
      context/
      services/
      types/
      utils/
      data/

  backend/
    app/
      main.py
      config.py
      routes/
      services/
      models/
        starlink/
      schemas/
      utils/
    tests/

  data/
    raw/
    processed/
    scripts/

  docs/
  .github/

Respect existing repository conventions.

Do not restructure unrelated files without approval.

## 5. General Agent Instructions

Before implementing changes:

1. Inspect the existing repository structure.
2. Read relevant documentation and source files.
3. Understand existing implementations.
4. Identify dependencies and affected components.
5. Determine the smallest reasonable implementation.
6. Implement the requested changes.
7. Run relevant tests and validation.
8. Summarize changes and remaining limitations.

Do not assume a file, function, dependency, API endpoint,
or environment variable exists without checking.

Do not overwrite working implementations unnecessarily.

Do not modify unrelated files.

Do not remove functionality unless explicitly requested.

Do not claim that code works unless it has been tested.

## 6. Engineering Principles

- Keep solutions simple and maintainable.
- Follow separation of concerns.
- Avoid unnecessary abstraction.
- Prefer reusable components.
- Avoid duplicated business logic.
- Use descriptive naming.
- Handle errors explicitly.
- Maintain consistent data contracts.
- Avoid premature optimization.
- Preserve backward compatibility where practical.
- Prioritize functional correctness over visual polish.

This is a hackathon MVP. Do not overengineer.

## 7. Frontend Guidelines

### Architecture

Use the Next.js App Router.

Organize components according to their responsibilities:

- layout/
- map/
- search/
- forecast/
- location/
- comparison/
- methodology/
- ui/

Keep API requests inside the services directory.

Keep shared TypeScript interfaces inside types/.

Keep mock data separate from presentation components.

Use client components only when browser APIs,
interactive state, or lifecycle hooks are necessary.

### TypeScript

- Prefer strict typing.
- Avoid using any.
- Define interfaces for API responses.
- Handle nullable and optional values explicitly.
- Remove unused imports and variables.
- Do not suppress TypeScript errors without justification.

### State Management

Maintain a consistent shared state for:

- Selected geographic location
- Selected forecast timestamp
- Search radius
- Travel dates
- Required connectivity hours
- Equipment type
- Destination recommendations
- Comparison selections

Map markers, forecast overlays, charts, and location
details must remain synchronized.

Do not introduce additional state management libraries
unless existing React state and context are insufficient.

### Design System

Use the existing map-first dark interface.

Colors:

- Background: #0B1017
- Secondary background: #111821
- Elevated surface: #18212C
- Border: #263240
- Primary text: #F1F5F9
- Secondary text: #94A3B8
- Accent: #38BDF8
- Excellent: #22C55E
- Good: #84CC16
- Moderate: #EAB308
- Elevated risk: #F97316
- High risk: #EF4444
- Unknown: #64748B

Use consistent risk thresholds throughout the UI.

Do not redesign existing components unless requested.

Preserve the established Figma design direction.

## 8. Geographic Mapping Guidelines

Use MapLibre GL JS with OpenFreeMap.

Preferred map style:

https://tiles.openfreemap.org/styles/dark

Fallback map style:

https://tiles.openfreemap.org/styles/liberty

### Requirements

- No paid map providers.
- No required map API keys.
- Preserve geographic accuracy.
- Maintain required map attribution.
- Support map zooming and panning.
- Support arbitrary coordinate selection.
- Support geographic overlays.
- Support destination markers.
- Preserve synchronization with the forecast timeline.

MapLibre coordinates use longitude followed by latitude.

Example:

[-122.4194, 37.7749]

Do not reverse coordinate ordering.

Do not create fictional geographic boundaries.

Do not fabricate geographic coordinates.

Do not present forecast grid resolution as actual
weather forecast accuracy.

If map resources fail, display a meaningful error state.

## 9. Backend Guidelines

Use FastAPI for backend functionality.

Maintain separation between:

- Routes
- Services
- Prediction models
- Request and response schemas
- Utility functions

Routes should handle HTTP requests and responses.

Services should coordinate business logic and external
data retrieval.

Prediction models should contain mathematical and
connectivity estimation logic.

Schemas should validate request and response data.

### Python Standards

- Use type hints.
- Follow PEP 8.
- Use descriptive function names.
- Use pathlib for filesystem paths.
- Use async HTTP requests where appropriate.
- Avoid blocking network operations in async routes.
- Handle external API failures.
- Set reasonable HTTP timeouts.
- Validate all external input.
- Avoid unnecessary global mutable state.

## 10. Weather API Integration

Use Open-Meteo for initial weather forecasts.

Base endpoint:

https://api.open-meteo.com/v1/forecast

Relevant weather variables include:

- Rain
- Showers
- Snowfall
- Precipitation probability
- Temperature
- Relative humidity
- Cloud coverage
- Wind speed
- CAPE
- Freezing level height

Only request variables supported by the selected
forecast model and API endpoint.

Do not assume every requested variable is available.

Preserve weather units and timestamp information.

Handle missing values and unavailable forecasts.

Cache weather requests where appropriate.

Avoid unnecessary repeated API requests.

Use batch coordinate requests when supported.

Never silently replace failed live forecasts with
simulated values.

## 11. Starlink Prediction Guidelines

The initial prediction engine estimates weather-related
Starlink connectivity suitability.

It does not predict guaranteed network performance.

Important environmental factors:

- Rain intensity
- Snow and ice
- Atmospheric liquid water
- Thunderstorm conditions
- Terrain and sky obstructions

Ordinary cloud coverage should not automatically be
treated as a major source of signal degradation.

Use documented physical principles where possible.

A simplified rain attenuation model may use:

gamma_R = k * R^alpha

Where:

- R is rain intensity in mm/hour.
- gamma_R is specific attenuation in dB/km.
- k and alpha depend on frequency and polarization.

Document all assumptions, coefficients, units,
heuristics, and limitations.

Do not describe an uncalibrated heuristic as a
scientifically validated Starlink prediction model.

### Suitability Scores

The suitability index ranges from 0 to 100.

Higher scores represent more favorable modeled
environmental conditions.

Scores are not:

- Outage probabilities
- Guaranteed uptime
- Predicted download speeds
- Actual Starlink service availability
- Confirmed installation feasibility

Do not fabricate sky obstruction assessments.

Return null or unknown when data is unavailable.

Keep the Starlink model separate from general
connectivity interfaces so cellular models can be
introduced in the future.

## 12. Recommendation Engine

Recommendations should consider:

- Geographic distance
- User-selected travel dates
- Required connectivity hours
- Average weather suitability
- Minimum weather suitability
- Elevated-risk periods

Prioritize the user's required connectivity hours.

Do not rank destinations solely using a single
forecast timestamp.

Distinguish hourly map scores from aggregate
trip suitability scores.

Use straight-line distance unless a real routing
service is implemented.

Do not fabricate driving distances or travel times.

Locations must not be presented as legal camping or
installation sites without supporting information.

## 13. API Contracts

Proposed endpoints:

GET  /api/health
GET  /api/locations
GET  /api/weather
GET  /api/connectivity
GET  /api/heatmap
POST /api/recommend
POST /api/compare

Use the existing implemented API contracts as the
source of truth.

Use consistent response schemas.

Use ISO 8601 timestamps with timezone information.

Use explicit units in measurement field names.

Keep frontend TypeScript interfaces synchronized
with backend Pydantic schemas.

When modifying an API contract:

1. Update the backend schema.
2. Update the backend implementation.
3. Update frontend interfaces.
4. Update affected API service functions.
5. Update documentation and tests.

Do not silently introduce breaking API changes.

## 14. Data Management

Use local JSON and GeoJSON for the initial MVP.

Keep source datasets separate from processed datasets.

data/raw/ contains original source data.

data/processed/ contains cleaned and transformed data.

data/scripts/ contains reproducible processing scripts.

Preserve source attribution and dataset licenses.

Do not commit unnecessarily large datasets.

Do not commit cached weather responses unless they
are intentional test fixtures.

Clearly distinguish between:

- Simulated data
- Forecast data
- Observed data
- Model-generated estimates

Use deterministic mock datasets where practical.

Do not independently generate contradictory values
for separate frontend components.

## 15. Security and Configuration

Never commit:

- API secrets
- Access tokens
- Passwords
- Private keys
- Real environment files

Use .env.example to document configuration.

Do not expose backend secrets through NEXT_PUBLIC_
environment variables.

Validate all user-provided coordinates and dates.

Restrict CORS to appropriate frontend origins.

Do not disable security controls to resolve errors.

Do not introduce paid services without approval.

## 16. Testing

### Frontend

Run available project commands for:

- TypeScript checking
- ESLint
- Production build
- Existing frontend tests

Typical commands:

npm run lint
npx tsc --noEmit
npm run build

Inspect package.json before running commands.

### Backend

Use Pytest.

Typical command:

python -m pytest

Prioritize tests for:

- Weather response parsing
- Missing weather values
- External API failures
- Geographic distance calculations
- Coordinate validation
- Suitability scoring
- Recommendation ranking
- Forecast timestamp alignment
- API response schemas

Mock external API requests in unit tests.

Do not require live external services for ordinary
unit tests.

Do not modify tests solely to make failing
implementations appear correct.

## 17. Git Workflow

Use feature branches.

Branch naming:

- feature/description
- fix/description
- refactor/description
- docs/description
- test/description

Use Conventional Commits:

- feat:
- fix:
- refactor:
- docs:
- test:
- chore:

Do not:

- Force push
- Reset unrelated changes
- Discard teammate modifications
- Commit directly to main
- Merge pull requests without authorization
- Push changes without explicit instruction

Preserve existing uncommitted changes.

## 18. Dependencies

Prefer existing dependencies.

Before installing a new dependency:

1. Check whether existing dependencies can solve it.
2. Verify compatibility with the project.
3. Determine whether it is necessary for the MVP.
4. Update the relevant dependency manifest.

Commit package-lock.json and requirements.txt changes
when dependency changes are intentional.

Do not replace existing frameworks without approval.

## 19. Documentation

Update relevant documentation whenever changes affect:

- Setup instructions
- Architecture
- API contracts
- Environment variables
- Prediction methodology
- Geographic datasets
- External integrations

Keep documentation consistent with implemented behavior.

Document limitations rather than overstating capabilities.

## 20. Definition of Done

A task is complete when:

- Requested functionality is implemented.
- Existing functionality is preserved.
- Relevant tests have been run.
- Type and lint errors are addressed.
- Error cases are handled appropriately.
- No secrets are exposed.
- Documentation is updated where necessary.
- Remaining limitations are disclosed.

At the end of each implementation task, summarize:

1. Changes made.
2. Files created or modified.
3. Tests and validation performed.
4. Known limitations.
5. Remaining work, if applicable.

## 21. Project Priorities

When tradeoffs are necessary, prioritize:

1. Functional correctness.
2. Accurate representation of data.
3. Core MVP functionality.
4. Frontend and backend integration.
5. Maintainability.
6. User experience.
7. Performance optimization.
8. Optional features.

The primary objective is a functional, credible,
end-to-end hackathon demonstration.

Do not sacrifice the core product to implement
unnecessary features.
