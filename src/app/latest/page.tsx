import type { Metadata } from "next";

import { ExploreTabs } from "@/components/explore-tabs";
import { getTimelinePage } from "@/lib/timeline";

export const metadata: Metadata = {
  title: "Latest AI News & Breakthroughs — NeuBench",
  description:
    "Browse recent AI research, product updates, model releases, and milestones.",
  alternates: {
    canonical: "/latest",
  },
  openGraph: {
    title: "Latest AI News & Breakthroughs — NeuBench",
    description: "Recent launches, papers, and AI developments organized by date.",
    type: "website",
  },
};

export const revalidate = 60;

export default async function LatestPage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const initialMode =
    params?.mode === "all"
      ? "all"
      : params?.mode === "foryou"
        ? "foryou"
        : "highlight";

  const initialStories = await getTimelinePage({}, 0, 50)
    .then((page) => page.stories)
    .catch(() => []);

  return <ExploreTabs initialView="latest" initialMode={initialMode} stories={initialStories} />;
}
