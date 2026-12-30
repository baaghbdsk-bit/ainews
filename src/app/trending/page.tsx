import type { Metadata } from "next";

import { ExploreTabs } from "@/components/explore-tabs";
import { getTrendingWindow } from "@/lib/timeline";

export const metadata: Metadata = {
  title: "Trending AI News — NeuBench",
  description:
    "Explore recent AI news ranked by freshness, coverage, editorial relevance and votes.",
  alternates: {
    canonical: "/trending",
  },
  openGraph: {
    title: "Trending AI News — NeuBench",
    description: "Recent AI developments and the coverage behind them.",
    type: "website",
  },
};

export const revalidate = 60;

export default async function TrendingPage() {
  const today = new Date().toISOString().slice(0, 10);
  const initialStories = await getTrendingWindow(today)
    .catch(() => []);

  return <ExploreTabs initialView="trending" trendDate={today} stories={initialStories} />;
}
