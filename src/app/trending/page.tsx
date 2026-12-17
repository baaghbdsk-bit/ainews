import type { Metadata } from "next";

import { ExploreTabs } from "@/components/explore-tabs";
import { getTimelinePage } from "@/lib/timeline";

export const metadata: Metadata = {
  title: "Trending AI News & Community Upvotes — NeuBench",
  description:
    "See what the global artificial intelligence community is upvoting and discussing right now across models, research, and tools.",
  alternates: {
    canonical: "/trending",
  },
  openGraph: {
    title: "Trending AI News & Community Upvotes — NeuBench",
    description: "What the community is upvoting and discussing right now.",
    type: "website",
  },
};

export const revalidate = 60;

export default async function TrendingPage() {
  const initialStories = await getTimelinePage({}, 0, 200)
    .then((page) => page.stories)
    .catch(() => []);

  return <ExploreTabs initialView="trending" stories={initialStories} />;
}
