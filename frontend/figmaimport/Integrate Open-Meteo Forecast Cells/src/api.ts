import { buildForecastGrid, destinations, SF } from "./data";
import type { DestinationRecommendation, GeographicCoordinate, SearchPreferences } from "./types";

const wait = (ms = 280) => new Promise((resolve) => setTimeout(resolve, ms));

export const signalScoutApi = {
  async getLocations() {
    await wait();
    return destinations;
  },
  async getHeatmap(center = SF, radiusMiles = 50, resolutionMiles?: number) {
    await wait(160);
    return buildForecastGrid(center, radiusMiles, resolutionMiles);
  },
  async recommend(preferences: SearchPreferences): Promise<DestinationRecommendation[]> {
    await wait(420);
    return destinations
      .filter((item) => item.distance <= preferences.radius)
      .sort((a, b) => b.score - a.score);
  },
  async weather(location: GeographicCoordinate) {
    await wait(200);
    return { location, source: "SignalScout demonstration model" };
  },
  async compare(ids: string[]) {
    await wait(240);
    return destinations.filter((item) => ids.includes(item.id));
  },
};
