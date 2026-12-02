// Centralized data access. All components consume these responses so the map,
// timeline, details, recommendations, and comparison share one forecast dataset.
import type {
  ConnectivityResponse,
  DataMode,
  GeographicCoordinate,
  HeatmapResponse,
  RecommendRequest,
  RecommendResponse,
  RegionId,
} from "@/types/connectivity";
import { demoConnectivity, demoHeatmap, demoRecommendations } from "./demo-service";

export const DATA_MODE: DataMode = process.env.NEXT_PUBLIC_DATA_MODE === "demo" ? "demo" : "live";
const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");
const REQUEST_TIMEOUT_MS = 30_000;

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, signal: combined });
  } catch (error) {
    if (signal?.aborted) throw error;
    const reason = timeout.aborted ? "timed out" : "could not be reached";
    throw new ApiError(`The SignalScout API ${reason}. Make sure the backend is running at ${API_BASE_URL}.`);
  }
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = await response.json() as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) {
        detail = body.detail.map((item: { msg?: string }) => item.msg ?? "").join("; ");
      }
    } catch {
      // Keep the HTTP status text.
    }
    throw new ApiError(detail || `Request failed with HTTP ${response.status}`, response.status);
  }
  return await response.json() as T;
}

export function fetchHeatmap(resolutionMiles: number, region: RegionId, signal?: AbortSignal): Promise<HeatmapResponse> {
  if (DATA_MODE === "demo") return demoHeatmap(resolutionMiles, region);
  const params = new URLSearchParams({ resolution_miles: String(resolutionMiles), region });
  return request(`/api/heatmap?${params}`, {}, signal);
}

export function fetchConnectivity(point: GeographicCoordinate, signal?: AbortSignal): Promise<ConnectivityResponse> {
  if (DATA_MODE === "demo") return demoConnectivity(point);
  const params = new URLSearchParams({ latitude: point.latitude.toFixed(5), longitude: point.longitude.toFixed(5) });
  return request(`/api/connectivity?${params}`, {}, signal);
}

export function fetchRecommendations(body: RecommendRequest, signal?: AbortSignal): Promise<RecommendResponse> {
  if (DATA_MODE === "demo") return demoRecommendations(body);
  return request("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, signal);
}
