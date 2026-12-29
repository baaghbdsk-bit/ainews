'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { getOrCreateClientId } from '@/components/story-actions/client-id';
import { getBookmarkStore } from '@/components/story-actions/bookmark-store';
import { confirmedUser } from './editor';
import { mergePreferences } from './preferences';
import { claimGuestVotes } from '@/lib/actions/votes';

export type AuthStatus = 'loading' | 'guest' | 'signed-in';

export interface AuthState {
  user: User | null;
  status: AuthStatus;
  clientId: string;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signUp: (email: string, password: string, fullName?: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Whether the account dialog is open. */
  authOpen: boolean;
  openAuth: () => void;
  closeAuth: () => void;
}

const GUEST_ID =
  typeof window === 'undefined' ? '' : getOrCreateClientId();

let user: User | null = null;
let ready = false;
let started = false;
let authOpen = false;

const listeners = new Set<() => void>();
let snapshot: AuthState;

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AuthState {
  return snapshot;
}

function openAuth() {
  authOpen = true;
  snapshot = buildSnapshot();
  emit();
}

function closeAuth() {
  authOpen = false;
  snapshot = buildSnapshot();
  emit();
}

function buildSnapshot(): AuthState {
  return {
    user,
    status: !ready ? 'loading' : user ? 'signed-in' : 'guest',
    clientId: user?.id ?? GUEST_ID,
    signIn,
    signInWithGoogle,
    signUp,
    sendMagicLink,
    resetPassword,
    updatePassword,
    signOut,
    authOpen,
    openAuth,
    closeAuth,
  };
}

snapshot = buildSnapshot();

/**
 * The snapshot used while the server HTML hydrates.
 *
 * It is deliberately frozen at "loading" and an empty client id: the server
 * cannot know the session or the guest token, and the browser's first render
 * has to match the markup that was sent. React swaps in the live snapshot
 * right after hydration.
 */
const SERVER_SNAPSHOT: AuthState = {
  user: null,
  status: 'loading',
  clientId: '',
  signIn,
  signInWithGoogle,
  signUp,
  sendMagicLink,
  resetPassword,
  updatePassword,
  signOut,
  authOpen: false,
  openAuth,
  closeAuth,
};

function getServerSnapshot(): AuthState {
  return SERVER_SNAPSHOT;
}

/** Where Supabase should send the reader back to after a link. */
function callbackUrl(nextPath?: string): string {
  const here = window.location;
  const next = nextPath ?? (['/login', '/signup'].includes(here.pathname) ? '/latest' : here.pathname + here.search);
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
}

/**
 * Move a guest's local saves onto the account they just signed in to.
 *
 * The votes move on the server (they are rows already); the saved stories are
 * local only, so this is the one place that has to hand them over. The
 * account's local copy is updated with the same set immediately, so every
 * mounted Save button flips without waiting for a reload. The guest copy is
 * cleared afterwards, or a story removed later would come back on next load.
 */
async function claimGuestBookmarks(userId: string): Promise<void> {
  if (!GUEST_ID || GUEST_ID === userId) return;

  const guestStore = getBookmarkStore(GUEST_ID);
  const guest = guestStore.read();
  if (!guest.size) return;

  const slugs = Array.from(guest);
  for (let offset = 0; offset < slugs.length; offset += 500) {
    if (user?.id !== userId) return;
    const res = await fetch('/api/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bookmark-Owner': userId },
      body: JSON.stringify({ slugs: slugs.slice(offset, offset + 500) }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return;
  }

  const accountStore = getBookmarkStore(userId);
  accountStore.write(new Set([...accountStore.read(), ...guest]));
  guestStore.write(new Set([...guestStore.read()].filter(slug => !guest.has(slug))));
}

async function importPreferences(userId: string) {
  const key = 'neubench_following_' + GUEST_ID;
  const raw = localStorage.getItem(key);
  const supabase = createClient();
  if (!raw || !supabase || user?.id !== userId) return;
  const data = mergePreferences(user.user_metadata ?? {}, JSON.parse(raw));
  const { error, data: result } = await supabase.auth.updateUser({ data });
  if (!error && result.user?.id === userId && localStorage.getItem(key) === raw) {
    localStorage.removeItem(key);
  }
}

async function claimGuest(userId: string) {
  if (!GUEST_ID || GUEST_ID === userId) return;
  // Let the auth listener release its session lock before updating preferences.
  await new Promise(resolve => setTimeout(resolve, 0));
  if (user?.id !== userId) return;
  await Promise.allSettled([importPreferences(userId), claimGuestBookmarks(userId)]);
  try {
    await claimGuestVotes(GUEST_ID);
  } catch {
    // A failed claim must never break the sign-in.
  }
}

/**
 * Run the guest transfer once per signed-in account.
 *
 * A link-based sign-in (magic link, email confirmation) establishes its
 * session after the page has loaded, so the only place that sees every kind of
 * sign-in is the auth state listener. The set makes the password path and the
 * listener share one run instead of claiming twice.
 */
let claimedFor: { userId: string; promise: Promise<void> } | null = null;

function ensureGuestClaim(userId: string): Promise<void> {
  if (claimedFor?.userId === userId) return claimedFor.promise;
  const promise = claimGuest(userId);
  claimedFor = { userId, promise };
  return promise;
}

/**
 * Resolves when the guest's votes and saved stories have reached the account.
 *
 * Reads that run on sign-in (the vote counts, for instance) wait for this so
 * they do not snapshot the account before the transfer landed and then show
 * the reader as having voted for nothing.
 */
export function whenAuthSettled(): Promise<void> {
  return claimedFor?.promise ?? Promise.resolve();
}

export async function refreshPreferences(id: string) {
  await whenAuthSettled();
  const client = createClient();
  if (!client || user?.id !== id) return;
  const before = user;
  const { data, error } = await client.auth.getUser();
  if (error || !data.user || data.user.id !== id || !confirmedUser(data.user)) throw new Error('Account unavailable');
  if (user !== before) return;
  user = data.user;
  snapshot = buildSnapshot();
  emit();
}


export async function signInWithGoogle(): Promise<void> {
  const supabase = createClient();
  if (!supabase) throw new Error('Authentication is not available.');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: callbackUrl(),
    },
  });
  if (error) {
    if (/failed to fetch|network/i.test(error.message)) {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    throw new Error(error.message);
  }
}

export async function signIn(email: string, password: string): Promise<void> {
  const supabase = createClient();
  if (!supabase) throw new Error('Authentication is not available.');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed') throw new Error('Confirm your email before signing in.');
  if (error) throw new Error(error.message);
  if (!confirmedUser(data.user)) throw new Error('Confirm your email before signing in.');

  if (data.user) {
    user = confirmedUser(data.user);
    ready = true;
    snapshot = buildSnapshot();
    emit();
    void ensureGuestClaim(data.user.id);
  }
}

async function registrationRequest(body: Record<string, string | undefined>) {
  const res = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 429) throw new Error('Please wait a minute before requesting another email.');
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error ?? 'Could not send a verification email. Please try again.');
  }
}

export function signUp(email: string, password: string, fullName?: string) {
  return registrationRequest({ email, password, fullName });
}

export function resendConfirmation(email: string) {
  return registrationRequest({ action: 'resend', email });
}

export async function resetPassword(email: string): Promise<void> {
  const supabase = createClient();
  if (!supabase) throw new Error('Authentication is not available.');
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: callbackUrl('/auth/reset-password'),
  });
  if (error) {
    if (/rate limit|too many|after \d+ seconds/i.test(error.message)) {
      throw new Error('Too many reset emails. Wait a minute and try again.');
    }
    if (/failed to fetch|network/i.test(error.message)) {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    throw new Error(error.message);
  }
}

export async function updatePassword(password: string): Promise<void> {
  const supabase = createClient();
  if (!supabase) throw new Error('Authentication is not available.');
  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (/failed to fetch|network/i.test(error.message)) {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    throw new Error(error.message);
  }

  if (data.user) {
    user = confirmedUser(data.user);
    ready = true;
    snapshot = buildSnapshot();
    emit();
  }
}

export async function sendMagicLink(email: string): Promise<void> {
  const supabase = createClient();
  if (!supabase) throw new Error('Authentication is not available.');
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: callbackUrl() },
  });
  if (error) throw new Error(error.message);
}

export async function signOut(): Promise<void> {
  const supabase = createClient();
  if (!supabase) return;
  await supabase.auth.signOut();
  // A guest token is kept, so the reading experience is unchanged after
  // signing out - the reader is not punished for it.
  user = null;
  ready = true;
  claimedFor = null;
  snapshot = buildSnapshot();
  emit();
}

/**
 * Starts listening for the session. Safe to call more than once.
 *
 * This is a plain store rather than a React context on purpose: the session
 * has to reach components deep in the tree, but the page must not be wrapped
 * in a client component, or the shell is flushed before the page can decide
 * its status and a missing story answers 200 instead of 404.
 */
export function startAuth(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  const supabase = createClient();
  if (!supabase) {
    ready = true;
    user = null;
    snapshot = buildSnapshot();
    emit();
    return;
  }

  supabase.auth.onAuthStateChange((event, session) => {
    user = confirmedUser(session?.user);
    if (!user) claimedFor = null;
    if (user) authOpen = false;
    ready = true;
    snapshot = buildSnapshot();
    emit();
    // Covers the link-based sign-ins that complete after the page loads.
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && user) {
      void ensureGuestClaim(user.id);
    }
  });
}

/** The session state. */
export function useAuth(): AuthState {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // The store is built once at module load, so the client id is known before
  // the first render. Nothing to wait for.
  useEffect(() => {
    startAuth();
  }, []);

  return state;
}

/** The account, and the actions a reader can take with it. */
export function useAccount() {
  const { user, status, signIn, signInWithGoogle, signUp, sendMagicLink, resetPassword, updatePassword, signOut } =
    useAuth();
  return useMemo(
    () => ({
      user,
      status,
      signIn,
      signInWithGoogle,
      signUp,
      sendMagicLink,
      resetPassword,
      updatePassword,
      signOut,
    }),
    [user, status, signIn, signInWithGoogle, signUp, sendMagicLink, resetPassword, updatePassword, signOut],
  );
}
