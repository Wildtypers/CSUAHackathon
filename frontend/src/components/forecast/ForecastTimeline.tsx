import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { formatBayAreaTime } from "@/utils/forecast";

interface ForecastTimelineProps {
  times: readonly string[];
  hour: number;
  playing: boolean;
  onHour: (value: number) => void;
  onPlay: () => void;
}

export function ForecastTimeline({ times, hour, playing, onHour, onPlay }: ForecastTimelineProps) {
  const last = Math.max(0, times.length - 1);
  const time = times[hour];
  const forecastTime = time
    ? formatBayAreaTime(time, { weekday: "short", month: "short", day: "numeric", hour: "numeric" })
    : "—";
  const unavailable = times.length === 0;
  const jumps = [0, 24, 48, last].filter((value, index, all) => value <= last && all.indexOf(value) === index);

  return (
    <div className="timeline" role="group" aria-label="Forecast timeline">
      <div className="timeline-time"><small>Forecast time · PT</small><strong>{forecastTime}</strong></div>
      <div className="timeline-controls">
        <button type="button" aria-label="Previous forecast hour" onClick={() => onHour(hour - 1)} disabled={unavailable || hour <= 0}>
          <ChevronLeft size={15} />
        </button>
        <button type="button" className="play" aria-label={playing ? "Pause forecast playback" : "Play forecast"} onClick={onPlay} disabled={unavailable}>
          {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
        </button>
        <button type="button" aria-label="Next forecast hour" onClick={() => onHour(hour + 1)} disabled={unavailable || hour >= last}>
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="timeline-range">
        <input type="range" min="0" max={last} value={hour} disabled={unavailable} onChange={(event) => onHour(Number(event.target.value))} aria-label="Forecast hour" aria-valuetext={forecastTime} />
        <div><span>Now</span><span>+24h</span><span>+48h</span><span>+{times.length}h</span></div>
      </div>
      <div className="time-jumps">
        {jumps.map((value) => (
          <button key={value} type="button" onClick={() => onHour(value)} disabled={unavailable}>
            {value === 0 ? "Today" : value === last ? `+${times.length}h` : `+${value}h`}
          </button>
        ))}
      </div>
    </div>
  );
}
