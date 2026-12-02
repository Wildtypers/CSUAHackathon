import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "SignalScout",
  description: "Explore forecast weather-related Starlink suitability around San Francisco and Los Angeles.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Browser extensions (e.g. "one sec") inject attributes on <html> before hydration.
    // This only silences attribute mismatches on this element, not its children.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
