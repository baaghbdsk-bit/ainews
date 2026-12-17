'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { BarChart2, Bookmark, Ellipsis, Newspaper, TrendingUp } from 'lucide-react';

const primaryLinks = [
  { href: '/latest', label: 'Highlight', icon: Newspaper, matchMode: 'highlight' as const },
  { href: '/trending', label: 'Trending', icon: TrendingUp, matchMode: null },
  { href: '/benchmarks', label: 'Benchmarks', icon: BarChart2, matchMode: null },
  { href: '/saved', label: 'Saved', icon: Bookmark, matchMode: null },
] as const;

const moreLinks = [
  { href: '/latest?mode=all', label: 'All Feed' },
  { href: '/latest?mode=foryou', label: 'For You' },
  { href: '/about', label: 'About' },
  { href: '/connect', label: 'Connect' },
] as const;

function MobilePrimaryNavigationInner() {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const mode = searchParams?.get('mode');
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const isLinkActive = (href: string, matchMode: 'highlight' | null) => {
    if (matchMode === 'highlight') return pathname === '/latest';
    return pathname === href;
  };

  const isMoreLinkActive = (href: string) => {
    if (href === '/latest?mode=all') return pathname === '/latest' && mode === 'all';
    if (href === '/latest?mode=foryou') return pathname === '/latest' && mode === 'foryou';
    return pathname === href;
  };

  const isMoreActive = moreLinks.some(({ href }) => isMoreLinkActive(href));
  const isAuthRoute =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/');
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  if (isAuthRoute || isAdminRoute) return null;

  return (
    <nav className="mobile-primary-nav" aria-label="Primary navigation">
      {isMoreOpen && (
        <div className="mobile-more-menu" id="mobile-more-menu">
          {moreLinks.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={isMoreLinkActive(href) ? 'page' : undefined}
              onClick={() => setIsMoreOpen(false)}
            >
              {label}
            </Link>
          ))}
        </div>
      )}
      <div className="mobile-primary-nav-items">
        {primaryLinks.map(({ href, label, icon: Icon, matchMode }) => {
          const isActive = isLinkActive(href, matchMode);
          return (
            <Link
              key={href}
              href={href}
              prefetch={false}
              className={isActive ? 'is-active' : undefined}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setIsMoreOpen(false)}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className={isMoreActive || isMoreOpen ? 'is-active' : undefined}
          aria-expanded={isMoreOpen}
          aria-controls="mobile-more-menu"
          onClick={() => setIsMoreOpen((open) => !open)}
        >
          <Ellipsis size={19} aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}

export function MobilePrimaryNavigation() {
  return (
    <Suspense fallback={null}>
      <MobilePrimaryNavigationInner />
    </Suspense>
  );
}
