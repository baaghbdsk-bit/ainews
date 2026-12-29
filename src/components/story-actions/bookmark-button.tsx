'use client';

import { useState } from 'react';
import { Bookmark } from 'lucide-react';
import { useAuth } from '@/lib/auth/store';
import { refreshBookmarks, setBookmark, useBookmarkMirror, useBookmarkSync } from './bookmark-store';

export function useBookmarks() {
  const { clientId, status } = useAuth();
  const bookmarks = useBookmarkMirror(clientId);
  const sync = useBookmarkSync(clientId, status === 'signed-in');
  return { bookmarks, sync, retry: () => refreshBookmarks(clientId) };
}

interface BookmarkButtonProps {
  slug: string;
  onBookmarkChange?: (slug: string, isBookmarked: boolean) => void;
  size?: 'sm' | 'md';
  className?: string;
}

export function BookmarkButton({ slug, onBookmarkChange, size = 'sm', className = '' }: BookmarkButtonProps) {
  const { user, clientId, status } = useAuth();
  const { bookmarks, sync, retry } = useBookmarks();
  const bookmarked = bookmarks.has(slug);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleToggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (sync === 'failed') {
      await retry();
      return;
    }
    setBusy(true);
    const ok = await setBookmark(clientId, slug, !bookmarked, Boolean(user));
    setBusy(false);
    setFailed(!ok && !user);
    if (ok) onBookmarkChange?.(slug, !bookmarked);
  };

  const label = sync === 'failed' ? 'Retry saved story sync' : failed ? 'Device storage unavailable. Retry save'
    : bookmarked ? 'Remove from saved stories' : user ? 'Save story for later' : 'Save on this device';
  const isSmall = size === 'sm';

  return (
    <button
      type="button"
      onClick={handleToggle}
      data-tour-target="bookmark"
      disabled={status === 'loading' || busy || sync === 'loading'}
      aria-busy={busy}
      aria-label={label}
      aria-pressed={bookmarked}
      className={`story-action-btn bookmark-btn ${bookmarked ? 'is-active' : ''} ${className}`}
      title={label}
    >
      <Bookmark
        size={isSmall ? 14 : 16}
        strokeWidth={bookmarked ? 2.5 : 1.8}
        className={`bookmark-icon ${bookmarked ? 'fill-current' : ''}`}
      />
      <span className="action-btn-label">{busy ? 'Saving…' : sync === 'failed' || failed ? 'Retry' : bookmarked ? 'Saved' : 'Save'}</span>
    </button>
  );
}
