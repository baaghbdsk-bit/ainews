import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';

const email = z.string().trim().email().max(254);
export const registration = z.union([
  z.object({ action: z.literal('resend'), email }).strict(),
  z.object({
    email,
    password: z.string().min(8).max(72),
    fullName: z.string().trim().max(100).optional(),
  }).strict(),
]);

export function returnPath(value: string | null) {
  if (!value?.startsWith('/') || /^\/[\\/]/.test(value) || /[\x00-\x1f\\]/.test(value)) return '/latest';
  const url = new URL(value, 'https://reader.invalid');
  if (/^\/(?:login|signup|api|auth)(?:\/|$)/i.test(url.pathname) && url.pathname !== '/auth/reset-password') return '/latest';
  return url.pathname.startsWith('//') ? '/latest' : url.pathname + url.search;
}

export async function requestConfirmation(
  auth: Pick<SupabaseClient['auth'], 'signUp' | 'resend' | 'signOut'>,
  input: z.infer<typeof registration>,
  emailRedirectTo: string,
) {
  const result = 'action' in input
    ? await auth.resend({ type: 'signup', email: input.email, options: { emailRedirectTo } })
    : await auth.signUp({
        email: input.email,
        password: input.password,
        options: { emailRedirectTo, data: input.fullName ? { full_name: input.fullName } : {} },
      });

  if (result.data?.session) {
    // A session here means the project's confirmation requirement has been disabled.
    await auth.signOut({ scope: 'local' });
    return 503;
  }
  const error = result.error;
  if (!error || ['user_already_exists', 'email_exists', 'user_not_found'].includes(error.code ?? '')) return 202;
  if (error.status === 429 || error.code === 'over_email_send_rate_limit') return 429;
  if (error.code === 'weak_password') return 422;
  return 503;
}
