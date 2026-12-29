import type { User } from '@supabase/supabase-js';

export function confirmedUser(user?: User | null): User | null {
  return user?.email && user.email_confirmed_at ? user : null;
}

export function isEditor(user: User | null): user is User {
  const role = confirmedUser(user)?.app_metadata?.role;
  return role === 'editor' || role === 'admin';
}

export function isAdmin(user: User | null): user is User {
  return confirmedUser(user)?.app_metadata?.role === 'admin';
}
