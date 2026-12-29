import type { Metadata } from "next";
import { SiteHeader } from "@/app/site-header";
import { SavedStoriesView } from "@/components/saved-stories-view";

export const metadata: Metadata = {
  title: "Saved stories",
  description:
    "Find and revisit the AI news and research you saved.",
  alternates: {
    canonical: "/saved",
  },
  openGraph: {
    title: "Saved stories",
    description: "Find and revisit the AI news and research you saved.",
    type: "website",
  },
};

export default function SavedPage() {
  return (
    <div className="site-frame archive-page">
      <SiteHeader className="story-article-topbar" />
      <SavedStoriesView />
    </div>
  );
}
