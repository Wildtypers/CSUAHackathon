import { isSupportedOrigin, LA, MAX_RADIUS_MILES, SF } from "@/utils/forecast";

const coordinatesPattern = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/;
export function originAreaError(includeLosAngeles: boolean) {
  return `Choose a starting location within ${MAX_RADIUS_MILES} miles of ${includeLosAngeles ? "San Francisco or Los Angeles" : "San Francisco"}.`;
}

export const defaultOriginLabel = "San Francisco, CA";

export async function resolveStartingLocation(input: string, signal: AbortSignal, includeLosAngeles = false) {
  const query = input.trim();
  if (!query) throw new Error("Enter a city, address, or coordinates.");

  if (/^san francisco(?:,?\s+(?:ca|california))?$/i.test(query)) {
    return { point: SF, label: defaultOriginLabel };
  }
  if (/^(?:los angeles|l\.?a\.?)(?:,?\s+(?:ca|california))?$/i.test(query)) {
    if (!includeLosAngeles) throw new Error(originAreaError(false));
    return { point: LA, label: "Los Angeles, CA" };
  }
  const coordinates = coordinatesPattern.exec(query);
  if (coordinates) {
    const point = { latitude: Number(coordinates[1]), longitude: Number(coordinates[2]) };
    if (!isSupportedOrigin(point, includeLosAngeles)) throw new Error(originAreaError(includeLosAngeles));
    return { point, label: query };
  }

  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({
    q: query,
    bbox: includeLosAngeles ? "-123.4,33.3,-117.3,38.6" : "-123.4,37,-121.4,38.6",
    limit: "5",
  }).toString();

  let data: { features?: unknown[] };
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
    if (!Array.isArray(data?.features)) throw new Error("Invalid place lookup response");
  } catch {
    signal.throwIfAborted();
    throw new Error("Place search is unavailable. Try again, enter coordinates, or pick a point on the map.");
  }

  for (const feature of data.features) {
    if (!feature || typeof feature !== "object" || !("geometry" in feature)) continue;
    const geometry = feature.geometry as { type?: unknown; coordinates?: unknown } | null;
    if (geometry?.type !== "Point" || !Array.isArray(geometry.coordinates)) continue;
    const [longitude, latitude] = geometry.coordinates;
    if (typeof longitude !== "number" || typeof latitude !== "number") continue;
    const point = { latitude, longitude };
    if (!isSupportedOrigin(point, includeLosAngeles)) continue;

    const properties = "properties" in feature
      ? feature.properties as { name?: unknown; city?: unknown; housenumber?: unknown; street?: unknown } | null
      : null;
    const name = typeof properties?.name === "string" ? properties.name : query;
    const city = typeof properties?.city === "string" ? properties.city : undefined;
    const address = typeof properties?.housenumber === "string" && typeof properties.street === "string"
      ? `${properties.housenumber} ${properties.street}`
      : name;
    return { point, label: city && city !== address ? `${address}, ${city}` : address };
  }

  throw new Error(`No matching place within ${MAX_RADIUS_MILES} miles of ${includeLosAngeles ? "San Francisco or Los Angeles" : "San Francisco"}. Try a more specific name or address.`);
}
