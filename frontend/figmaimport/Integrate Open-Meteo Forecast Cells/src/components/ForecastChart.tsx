import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { scoreColor } from "../data";
import type { HourlyConnectivityForecast } from "../types";

export default function ForecastChart({ data, hour, color = "#38BDF8" }: { data: HourlyConnectivityForecast[]; hour: number; color?: string }) {
  const chartData = data.map((entry) => ({
    ...entry,
    label: entry.date.toLocaleTimeString("en-US", { hour: "numeric" }),
    day: entry.date.toLocaleDateString("en-US", { weekday: "short" }),
  }));
  return (
    <div className="forecast-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chartData} margin={{ top: 5, right: 6, left: -25, bottom: 0 }}>
          <ReferenceArea y1={90} y2={100} fill="#22C55E" fillOpacity={0.05} />
          <ReferenceArea y1={70} y2={90} fill="#EAB308" fillOpacity={0.04} />
          <ReferenceArea y1={0} y2={70} fill="#EF4444" fillOpacity={0.04} />
          <CartesianGrid stroke="#263240" strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="hour" tickFormatter={(value) => value % 12 === 0 ? chartData[value]?.day : ""} tick={{ fill: "#64748B", fontSize: 10 }} axisLine={false} tickLine={false} interval={0} />
          <YAxis domain={[40, 100]} ticks={[40, 60, 80, 100]} tick={{ fill: "#64748B", fontSize: 10 }} axisLine={false} tickLine={false} />
          <Tooltip
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as HourlyConnectivityForecast & { label: string; day: string } | undefined;
              return active && point ? <div className="chart-tooltip"><strong>{point.day} {point.label}</strong><span style={{ color: scoreColor(point.score) }}>{point.score}/100 suitability</span><small>{point.rain} mm/h rain</small></div> : null;
            }}
          />
          <ReferenceArea x1={9} x2={17} fill="#38BDF8" fillOpacity={0.055} />
          <ReferenceLine x={hour} stroke="#F1F5F9" strokeWidth={1} strokeDasharray="3 3" />
          <Line type="monotone" dataKey="score" stroke={color} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: color, stroke: "#0B1017", strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
