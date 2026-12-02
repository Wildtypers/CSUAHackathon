export const weatherLayerLegend = [
  { label: "0–19%", color: "#164E63", min: 0 },
  { label: "20–39%", color: "#0369A1", min: 20 },
  { label: "40–59%", color: "#0284C7", min: 40 },
  { label: "60–79%", color: "#38BDF8", min: 60 },
  { label: "80–100%", color: "#BAE6FD", min: 80 },
];

export function weatherLayerColor(value: number) {
  return weatherLayerLegend.findLast(({ min }) => value >= min)?.color ?? "#64748B";
}
