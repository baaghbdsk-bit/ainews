'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PwaInstallPrompt } from './pwa-install-prompt';
import { usePathname, useSearchParams } from 'next/navigation';
import { BarChart2, Bookmark, Ellipsis, Newspaper, TrendingUp } from 'lucide-react';

const primaryLinks = [
  { href: '/latest', label: 'News', icon: Newspaper, matchMode: 'highlight' as const },
  { href: '/trending', label: 'Trending', icon: TrendingUp, matchMode: null },
  { href: '/benchmarks', label: 'Benchmarks', icon: BarChart2, matchMode: null },
  { href: '/saved', label: 'Saved', icon: Bookmark, matchMode: null },
] as const;

const moreLinks = [
  { href: '/models', label: 'Model directory' },
  { href: '/events', label: 'AI calendar' },
  { href: '/latest?mode=all', label: 'All Feed' },
  { href: '/latest?mode=foryou', label: 'For You' },
  { href: '/about', label: 'About' },
  { href: '/connect', label: 'Connect' },
] as const;

function MobilePrimaryNavigationInner({ slotRef }: { slotRef: (node: HTMLDivElement | null) => void }) {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const mode = searchParams?.get('mode');
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const menuRef = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isMoreOpen) return;
    const outside = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setIsMoreOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [isMoreOpen]);

  const isLinkActive = (href: string, matchMode: 'highlight' | null) => {
    if (matchMode === 'highlight') return pathname === '/latest';
    return pathname === href || pathname.startsWith(href + '/');
  };

  const isMoreLinkActive = (href: string) => {
    if (href === '/latest?mode=all') return pathname === '/latest' && mode === 'all';
    if (href === '/latest?mode=foryou') return pathname === '/latest' && mode === 'foryou';
    return pathname === href;
  };

  const isMoreActive = pathname !== '/latest' && moreLinks.some(({ href }) => isMoreLinkActive(href));
  const isAuthRoute =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/');
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  if (isAuthRoute || isAdminRoute) return null;

  return (
    <nav ref={menuRef} className="mobile-primary-nav" aria-label="Primary navigation">
        <div className="mobile-more-menu" id="mobile-more-menu" hidden={!isMoreOpen}>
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
          <div id="mobile-install-slot" ref={slotRef} />
        </div>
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
          ref={trigger}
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
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <Suspense fallback={null}>
        <MobilePrimaryNavigationInner slotRef={setSlot} />
      </Suspense>
      <PwaInstallPrompt slot={slot} />
    </>
  );
}
