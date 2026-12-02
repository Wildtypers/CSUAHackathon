import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { FORECAST_HORIZON_HOURS, formatForecastTime } from "@/data/demo-forecast";

interface ForecastTimelineProps {
  hour: number;
  playing: boolean;
  onHour: (value: number) => void;
  onPlay: () => void;
}

export function ForecastTimeline({ hour, playing, onHour, onPlay }: ForecastTimelineProps) {
  const forecastTime = formatForecastTime(hour, { weekday: "short", month: "short", day: "numeric", hour: "numeric" });

  return (
    <div className="timeline" role="group" aria-label="Forecast timeline">
      <div className="timeline-time"><small>Forecast time · PT</small><strong>{forecastTime}</strong></div>
      <div className="timeline-controls">
        <button type="button" aria-label="Previous forecast hour" onClick={() => onHour(hour - 1)} disabled={hour <= 0}>
          <ChevronLeft size={15} />
        </button>
        <button type="button" className="play" aria-label={playing ? "Pause forecast playback" : "Play forecast"} onClick={onPlay}>
          {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
        </button>
        <button type="button" aria-label="Next forecast hour" onClick={() => onHour(hour + 1)} disabled={hour >= FORECAST_HORIZON_HOURS}>
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="timeline-range">
        <input type="range" min="0" max={FORECAST_HORIZON_HOURS} value={hour} onChange={(event) => onHour(Number(event.target.value))} aria-label="Forecast hour" aria-valuetext={forecastTime} />
        <div><span>Now</span><span>+24h</span><span>+48h</span><span>+{FORECAST_HORIZON_HOURS}h</span></div>
      </div>
      <div className="time-jumps">
        <button type="button" onClick={() => onHour(0)}>Today</button>
        <button type="button" onClick={() => onHour(24)}>+24h</button>
        <button type="button" onClick={() => onHour(48)}>+48h</button>
        <button type="button" onClick={() => onHour(FORECAST_HORIZON_HOURS)}>+{FORECAST_HORIZON_HOURS}h</button>
      </div>
    </div>
  );
}
