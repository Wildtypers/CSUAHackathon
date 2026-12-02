import { CircleAlert, Clock, RefreshCw } from "lucide-react";
import type { DataMode, ForecastSource } from "@/types/connectivity";
import { formatBayAreaTime, isStale } from "@/utils/forecast";

interface DataStatusBannerProps {
  mode: DataMode;
  loading: boolean;
  error?: string;
  sources: ForecastSource[];
  onRetry: () => void;
}

export function DataStatusBanner({ mode, loading, error, sources, onRetry }: DataStatusBannerProps) {
  if (mode === "demo") {
    return <div className="data-banner" role="status"><CircleAlert size={13} /> Demo mode: all forecasts and scores are simulated.</div>;
  }
  if (error) {
    return (
      <div className="data-banner error" role="alert">
        <CircleAlert size={13} /> Forecast unavailable: {error}
        <button type="button" onClick={onRetry}><RefreshCw size={11} /> Retry</button>
      </div>
    );
  }
  if (loading) {
    return <div className="data-banner" role="status"><span className="spinner" /> Loading Open-Meteo forecasts…</div>;
  }
  const stale = sources.find((source) => isStale(source.fetched_at, source.stale));
  if (stale) {
    const fetched = formatBayAreaTime(stale.fetched_at, { weekday: "short", hour: "numeric", minute: "2-digit" });
    return (
      <div className="data-banner warning" role="status">
        <Clock size={13} /> Forecast may be outdated (retrieved {fetched} PT).
        <button type="button" onClick={onRetry}><RefreshCw size={11} /> Refresh</button>
      </div>
    );
  }
  return null;
}
