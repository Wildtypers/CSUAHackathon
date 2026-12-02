# SignalScout frontend

SignalScout is a Next.js App Router dashboard for exploring forecast weather-related Starlink suitability around San Francisco and Los Angeles.

## Run locally

Start the backend first (see `../backend/README.md`); it serves forecasts at `http://localhost:8000`. Then, from `frontend/`, install dependencies and start the app.

```sh
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). The app needs no API keys. Copy `.env.example` to `.env.local` to change the backend URL or to enable demo mode. The basemap loads from OpenFreeMap and requires a network connection and WebGL support.

## Design and data

The active dashboard and its components live under `src/app/` and `src/components/`. The original Figma Make export under `figmaimport/` remains available as a design reference. A separate Vite server is unnecessary.

All forecast data comes from the backend through `src/services/api.ts`. The heatmap response defines the 72-hour timeline, and the map grid, markers, location panel, recommendations and comparison all read the same backend-generated hourly predictions by timestamp. Scores estimate modeled rain attenuation from Open-Meteo forecasts. See [`docs/methodology.md`](../docs/methodology.md).

The app uses the California campground coordinates from the Figma export as candidate locations. San Francisco is the default starting point. Enter a city, address, or latitude and longitude separated by a comma in Starting location, then press Enter or click the search icon. Find Best Locations also applies the typed location along with the other travel filters. The crosshair lets you set the origin directly on the map. City and address lookups use the [Photon demo server](https://github.com/komoot/photon#demo-server) with [OpenStreetMap data](https://www.openstreetmap.org/copyright) and require internet access. Starting points must be within 50 miles of San Francisco or Los Angeles (34.0522, -118.2437). Enter “Los Angeles” or “LA” to switch regions without a place lookup. The starting point is sent to `/api/recommend`, so the search radius and destination distances (straight-line) use it. The forecast grid covers the full region (San Francisco or Los Angeles) that contains the starting point.

If the backend is unreachable, the app shows an error with a retry button. It never substitutes simulated data. Setting `NEXT_PUBLIC_DATA_MODE=demo` switches explicitly to the deterministic simulated dataset in `src/data/demo-forecast.ts`, labeled "Demo" throughout the UI.

Candidate locations come from the California campground coordinates in `src/data/californiaCampgrounds.json`. Distances are straight-line. Sky obstruction, site access and installation eligibility are not assessed. The forecast grid spacing is display sampling only.

## Checks

```sh
npm run lint
npx tsc --noEmit
npm run build
```
