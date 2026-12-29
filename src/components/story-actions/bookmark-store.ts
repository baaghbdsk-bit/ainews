'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { whenAuthSettled } from '@/lib/auth/store';
import {
  getIdentityStore,
  useIdentityMirror,
  type IdentityStore,
} from './identity-store';

export type { IdentityStore };

const BOOKMARKS_BASE = 'signal_bookmarked_stories';

/** The store for an identity's saved stories. */
export function getBookmarkStore(clientId: string): IdentityStore {
  return getIdentityStore(BOOKMARKS_BASE, clientId);
}

/** The identity's saved stories, re-read when the identity changes. */
export function useBookmarkMirror(clientId: string): Set<string> {
  return useIdentityMirror(BOOKMARKS_BASE, clientId);
}

type SyncStatus = 'loading' | 'ready' | 'failed';
type Sync = {
  status: SyncStatus;
  listeners: Set<() => void>;
  controller?: AbortController;
  refresh?: () => void;
  pending: Set<string>;
};

const accounts = new Map<string, Sync>();

function state(id: string): Sync {
  let sync = accounts.get(id);
  if (!sync) {
    sync = { status: 'loading', listeners: new Set(), pending: new Set() };
    accounts.set(id, sync);
  }
  return sync;
}

function notify(sync: Sync, status: SyncStatus) {
  sync.status = status;
  sync.listeners.forEach(fn => fn());
}

export async function refreshBookmarks(id: string) {
  const sync = state(id);
  if (sync.controller || sync.pending.size || !sync.listeners.size) return;
  const controller = new AbortController();
  sync.controller = controller;
  notify(sync, 'loading');
  try {
    await whenAuthSettled();
    if (controller.signal.aborted) return;
    const res = await fetch('/api/bookmarks', {
      cache: 'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    });
    if (!res.ok) throw new Error();
    const { userId, slugs } = await res.json();
    if (userId !== id || !Array.isArray(slugs) || slugs.some(slug => typeof slug !== 'string')) {
      throw new Error();
    }
    if (controller.signal.aborted) return;
    const store = getBookmarkStore(id);
    store.write(new Set(slugs));
    if (store.snapshot() !== JSON.stringify([...new Set(slugs)])) throw new Error();
    notify(sync, 'ready');
  } catch {
    if (!controller.signal.aborted) notify(sync, 'failed');
  } finally {
    if (sync.controller === controller) sync.controller = undefined;
  }
}

export function useBookmarkSync(id: string, signedIn: boolean) {
  const subscribe = useCallback((listener: () => void) => {
    if (!signedIn) return () => {};
    const sync = state(id);
    sync.listeners.add(listener);
    if (sync.listeners.size === 1) {
      sync.refresh = () => void refreshBookmarks(id);
      window.addEventListener('focus', sync.refresh);
      window.addEventListener('online', sync.refresh);
      sync.controller?.abort();
      sync.controller = undefined;
      sync.refresh();
    }
    return () => {
      sync.listeners.delete(listener);
      if (!sync.listeners.size && sync.refresh) {
        window.removeEventListener('focus', sync.refresh);
        window.removeEventListener('online', sync.refresh);
        sync.controller?.abort();
        sync.status = 'loading';
      }
    };
  }, [id, signedIn]);
  return useSyncExternalStore(subscribe, () => signedIn ? state(id).status : 'ready', () => 'loading' as const);
}

export async function setBookmark(id: string, slug: string, saved: boolean, signedIn: boolean) {
  const sync = state(id);
  if (sync.pending.has(slug) || (signedIn && sync.status !== 'ready')) return false;
  sync.pending.add(slug);
  try {
    if (signedIn) {
      const response = await fetch('/api/bookmarks', {
        method: saved ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json', 'X-Bookmark-Owner': id },
        body: JSON.stringify({ slug }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
    }
    const store = getBookmarkStore(id);
    const next = store.read();
    if (saved) next.add(slug);
    else next.delete(slug);
    store.write(next);
    if (store.read().has(slug) !== saved) throw new Error();
    return true;
  } catch {
    if (signedIn) notify(sync, 'failed');
    return false;
  } finally {
    sync.pending.delete(slug);
    if (!sync.pending.size && sync.status === 'loading') void refreshBookmarks(id);
  }
}
