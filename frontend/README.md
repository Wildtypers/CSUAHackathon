# SignalScout frontend

SignalScout is a Next.js App Router dashboard for exploring simulated Starlink weather suitability around San Francisco and Los Angeles.

## Run locally

From `frontend/`, install dependencies and start the app.

```sh
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). The app needs no API keys. The basemap loads from OpenFreeMap and requires a network connection and WebGL support.

## Design and data

The active dashboard and its components live under `src/app/` and `src/components/`. The original Figma Make export under `figmaimport/` remains available as a design reference. A separate Vite server is unnecessary.

The app uses California campground records from the Figma export within 50 straight-line miles of San Francisco or Los Angeles. The Los Angeles reference point is 34.0522, -118.2437, as listed in the [City of Los Angeles biodiversity report](https://sanitation.lacity.gov/cs/groups/public/documents/document/y250/mdi0/~edisp/cnt024743.pdf#page=14). San Francisco is the default starting point. Enter a city, address, or latitude and longitude separated by a comma in Starting location, then press Enter or click the search icon. Find Best Locations also applies the typed location along with the other travel filters. The crosshair lets you set the origin directly on the map. City and address lookups use the [Photon demo server](https://github.com/komoot/photon#demo-server) with [OpenStreetMap data](https://www.openstreetmap.org/copyright) and require internet access. Starting points must be within 50 miles of either city. Enter “Los Angeles” to switch regions without a place lookup. The search radius (up to 50 miles), destination distances, and forecast grid use the new starting point. Recommendations rank by the average simulated suitability during the selected travel dates and required hours. Minimum score, time below moderate suitability, and distance break ties. The timeline, map layers, and location charts use the same hourly forecast in Pacific time.

Weather and suitability values come from a local demonstration model. Candidate scores use a baseline derived from each dataset ID, hourly variation, and a penalty of 9 suitability points per simulated mm/h of rain. For custom coordinates and grid cell centers, the nearest candidate supplies the simulated weather and the score is reduced by about 0.18 points per straight-line mile from that candidate.

Live Open-Meteo forecasts, sky obstruction data, Starlink throughput and availability, and site access or installation eligibility are outside the demo's coverage. The forecast grid shows the spacing of the display cells.

## Checks

```sh
npm run lint
npx tsc --noEmit
npm run build
```
