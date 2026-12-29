import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { registration, requestConfirmation } from '@/lib/auth/registration';
import { clientIp, jsonNoStore, rateLimit, readJsonBody, tooManyRequests } from '@/lib/supabase/api-guard';

export async function POST(request: NextRequest) {
  const origin = request.nextUrl.origin;
  if (request.headers.get('origin') && request.headers.get('origin') !== origin) {
    return jsonNoStore({ error: 'Please reload and try again.' }, { status: 403 });
  }
  const limit = rateLimit(`registration:${clientIp(request)}`, 5, 60_000);
  if (!limit.allowed) return tooManyRequests(limit.retryAfterSeconds);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = registration.safeParse(body.body);
  if (!parsed.success) {
    return jsonNoStore({ error: 'Use a valid email and a password of 8 to 72 characters.' }, { status: 400 });
  }

  try {
    const { auth } = await createClient();
    const status = await requestConfirmation(auth, parsed.data, origin + '/auth/callback');
    if (status === 202) return jsonNoStore({ ok: true }, { status });
    if (status === 429) return tooManyRequests(60);
    if (status === 422) return jsonNoStore({ error: 'Choose a stronger password.' }, { status });
  } catch {
    // Never log the submitted credentials or return provider details.
  }
  return jsonNoStore({ error: 'We could not send a confirmation email. Try again later or use Google.' }, { status: 503 });
}
