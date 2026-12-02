# SignalScout frontend

SignalScout is a Next.js App Router dashboard for exploring simulated Starlink weather suitability across the San Francisco Bay Area.

## Run locally

From `frontend/`, install dependencies and start the app.

```sh
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). The app needs no API keys. The basemap loads from OpenFreeMap and requires a network connection and WebGL support.

## Design and data

The active dashboard and its components live under `src/app/` and `src/components/`. The original Figma Make export under `figmaimport/` remains available as a design reference. A separate Vite server is unnecessary.

The app uses the California campground coordinates from the Figma export as candidate locations. San Francisco is the default starting point. Enter a city, address, or latitude and longitude separated by a comma in Starting location, then press Enter or click the search icon. Find Best Locations also applies the typed location along with the other travel filters. The crosshair lets you set the origin directly on the map. City and address lookups use the [Photon demo server](https://github.com/komoot/photon#demo-server) with [OpenStreetMap data](https://www.openstreetmap.org/copyright) and require internet access. Starting points must be within 50 miles of San Francisco. The search radius (up to 50 miles), destination distances, and forecast grid use the new starting point. Recommendations rank by the average simulated suitability during the selected travel dates and required hours. Minimum score, time below moderate suitability, and distance break ties. The timeline, map layers, and location charts use the same hourly forecast in Pacific time.

Weather and suitability values come from a local demonstration model. Candidate scores use a baseline derived from each dataset ID, hourly variation, and a penalty of 9 suitability points per simulated mm/h of rain. For custom coordinates and grid cell centers, the nearest candidate supplies the simulated weather and the score is reduced by about 0.18 points per straight-line mile from that candidate.

Live Open-Meteo forecasts, sky obstruction data, Starlink throughput and availability, and site access or installation eligibility are outside the demo's coverage. The forecast grid shows the spacing of the display cells.

## Checks

```sh
npm run lint
npx tsc --noEmit
npm run build
```
