import { useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { HourlyPrediction } from "@/types/connectivity";
import { formatBayAreaTime, formatScore, formatValue, indexByTime, scoreColor } from "@/utils/forecast";

interface ForecastChartProps {
  data: readonly HourlyPrediction[];
  times: readonly string[];
  hourIndex: number;
  color?: string;
  requiredTimes?: readonly string[];
}

function requiredHourRanges(hours: number[]) {
  const ranges: { start: number; end: number }[] = [];
  for (const hour of hours) {
    const previous = ranges.at(-1);
    if (previous && previous.end + 1 === hour) {
      previous.end = hour;
    } else {
      ranges.push({ start: hour, end: hour });
    }
  }
  return ranges;
}

export default function ForecastChart(props: ForecastChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hasEnteredView, setHasEnteredView] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const container = containerRef.current;
    if (!container || hasEnteredView) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setHasEnteredView(true);
        observer.disconnect();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasEnteredView]);

  return (
    <div ref={containerRef} className="forecast-chart">
      {hasEnteredView && <ForecastPlot {...props} />}
    </div>
  );
}

function ForecastPlot({ data, hour, color = "#38BDF8", requiredHours = [] }: ForecastChartProps) {
  const chartData = useMemo(() => data.map((entry) => ({
    ...entry,
    label: formatBayAreaTime(entry.date, { hour: "numeric" }),
    day: formatBayAreaTime(entry.date, { weekday: "short" }),
  })), [data]);
  const lowerBound = Math.min(40, ...data.map((entry) => entry.score));
  const tickHours = chartData.filter((point) => point.hour % 12 === 0).map((point) => point.hour);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={{ top: 5, right: 6, left: -25, bottom: 0 }}>
        <ReferenceArea y1={90} y2={100} fill="#22C55E" fillOpacity={0.05} />
        <ReferenceArea y1={70} y2={90} fill="#EAB308" fillOpacity={0.04} />
        <ReferenceArea y1={lowerBound} y2={70} fill="#EF4444" fillOpacity={0.04} />
        <CartesianGrid stroke="#263240" strokeDasharray="2 4" vertical={false} />
        <XAxis
          dataKey="hour"
          type="number"
          domain={[0, FORECAST_HORIZON_HOURS]}
          ticks={tickHours}
          tickFormatter={(value: number) => chartData.find((point) => point.hour === value)?.day ?? ""}
          tick={{ fill: "#64748B", fontSize: 10 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis domain={[lowerBound, 100]} ticks={[40, 60, 80, 100]} tick={{ fill: "#64748B", fontSize: 10 }} axisLine={false} tickLine={false} />
        <Tooltip
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as (typeof chartData)[number] | undefined;
            return active && point ? (
              <div className="chart-tooltip">
                <strong>{point.day} {point.label}</strong>
                <span style={{ color: scoreColor(point.score) }}>{point.score}/100 suitability</span>
                <small>{point.rain} mm/h rain</small>
              </div>
            ) : null;
          }}
        />
        {requiredHourRanges(requiredHours).map(({ start, end }) => (
          <ReferenceArea
            key={start}
            x1={Math.max(0, start - 0.5)}
            x2={Math.min(FORECAST_HORIZON_HOURS, end + 0.5)}
            fill="#38BDF8"
            fillOpacity={0.055}
          />
        ))}
        <ReferenceLine x={hour} stroke="#F1F5F9" strokeWidth={1} strokeDasharray="3 3" />
        <Line type="monotone" dataKey="score" stroke={color} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: color, stroke: "#0B1017", strokeWidth: 2 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
