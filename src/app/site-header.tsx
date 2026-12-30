"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NeubenchLogo } from "@/components/neubench-logo";
import { AccountButton } from "@/components/auth/account-button";

function GlobalNavLinks() {
  const pathname = usePathname() || "";
  const isHighlightActive = pathname === "/latest" || pathname === "/explore";
  const isTrendingActive = pathname === "/trending";
  const isSavedActive = pathname === "/saved";
  const isBenchmarksActive = pathname === "/benchmarks" || pathname.startsWith("/benchmarks/");

  return (
    <nav className="global-nav" aria-label="Primary navigation">
      <Link
        className={`global-nav-link ${isHighlightActive ? "active" : ""}`}
        aria-current={isHighlightActive ? "page" : undefined}
        href="/latest"
        prefetch={false}
      >
        Highlight
      </Link>
      <Link
        className="global-nav-link"
        href="/latest?mode=all"
        prefetch={false}
      >
        All Feed
      </Link>
      <Link
        className="global-nav-link"
        href="/latest?mode=foryou"
        prefetch={false}
      >
        For You
      </Link>
      <Link
        className={`global-nav-link ${isTrendingActive ? "active" : ""}`}
        aria-current={isTrendingActive ? "page" : undefined}
        href="/trending"
        prefetch={false}
      >
        Trending
      </Link>
      <Link
        className={`global-nav-link ${isSavedActive ? "active" : ""}`}
        aria-current={isSavedActive ? "page" : undefined}
        href="/saved"
        prefetch={false}
      >
        Saved
      </Link>
      <Link
        className={`global-nav-link ${isBenchmarksActive ? "active" : ""}`}
        aria-current={isBenchmarksActive ? "page" : undefined}
        href="/benchmarks"
        prefetch={false}
      >
        Benchmarks
      </Link>
      <Link href="/events" prefetch={false} className={`global-nav-link ${pathname === '/events' ? 'active' : ''}`}
        aria-current={pathname === '/events' ? 'page' : undefined}>Events</Link>
    </nav>
  );
}

/**
 * The site header shell, shared by benchmarks, article pages, loading
 * skeleton, and 404 page so navigation renders identically everywhere.
 */
export function SiteHeader({
  children,
  className,
  right,
}: {
  children?: React.ReactNode;
  className?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className={`topbar archive-topbar${className ? ` ${className}` : ""}`}>
      <Link className="wordmark" href="/latest" aria-label="NEUBENCH, latest AI news" title="NEUBENCH latest AI news">
        <NeubenchLogo variant="icon" size={28} />
      </Link>
      <GlobalNavLinks />
      <div className="account-slot">
        {children}
        {right}
        <AccountButton iconOnly />
      </div>
    </header>
  );
}
