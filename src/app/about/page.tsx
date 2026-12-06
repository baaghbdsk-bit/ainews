import type { Metadata } from "next";
import { SiteHeader } from "@/app/site-header";
import { AboutMainView } from "@/components/views-about";

export const metadata: Metadata = {
  title: "About NeuBench",
  description:
    "Learn how NeuBench organizes AI research, product updates, model releases, policy developments, and benchmark comparisons.",
  alternates: {
    canonical: "/about",
  },
  openGraph: {
    title: "About NeuBench",
    description:
      "A searchable, date-based index of AI developments with source links and benchmark comparisons.",
    type: "website",
  },
};

export default function AboutPage() {
  return (
    <main className="site-frame archive-page">
      <SiteHeader className="story-article-topbar" />
      <AboutMainView />
    </main>
  );
}
