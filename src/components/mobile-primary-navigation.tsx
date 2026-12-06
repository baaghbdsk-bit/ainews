'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart2, Bookmark, Ellipsis, Newspaper, TrendingUp } from 'lucide-react';

const primaryLinks = [
  { href: '/latest', label: 'Latest', icon: Newspaper },
  { href: '/trending', label: 'Trending', icon: TrendingUp },
  { href: '/benchmarks', label: 'Benchmarks', icon: BarChart2 },
  { href: '/saved', label: 'Saved', icon: Bookmark },
] as const;

const moreLinks = [
  { href: '/about', label: 'About' },
  { href: '/connect', label: 'Connect' },
] as const;

export function MobilePrimaryNavigation() {
  const pathname = usePathname() || '/';
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const isPathActive = (href: string) => pathname === href;
  const isMoreActive = moreLinks.some(({ href }) => isPathActive(href));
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
              aria-current={isPathActive(href) ? 'page' : undefined}
              onClick={() => setIsMoreOpen(false)}
            >
              {label}
            </Link>
          ))}
        </div>
      )}
      <div className="mobile-primary-nav-items">
        {primaryLinks.map(({ href, label, icon: Icon }) => {
          const isActive = pathname === href;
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
