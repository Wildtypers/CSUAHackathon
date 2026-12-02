"use client";

import dynamic from "next/dynamic";

const Dashboard = dynamic(() => import("@/components/layout/SignalScoutDashboard"), {
  ssr: false,
  loading: () => <main className="app-loading" role="status">Loading SignalScout…</main>,
});

export default function DashboardLoader() {
  return <Dashboard />;
}
