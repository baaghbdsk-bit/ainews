import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

import { returnPath } from '@/lib/auth/registration';

/**
 * Where Supabase sends the reader back after a magic link, an email
 * confirmation, or an OAuth callback.
 *
 * A link opened in the same browser arrives as a `code` (PKCE). A link opened
 * elsewhere - the usual case for email - cannot exchange a code it does not
 * have the verifier for, so the token hash is verified instead.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const flowId = searchParams.get('sb_flow_id');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const next = returnPath(searchParams.get('next'));
  const isRecovery = type === 'recovery' || next.startsWith('/auth/reset-password');

  const failure = () =>
    NextResponse.redirect(
      isRecovery ? `${origin}/auth/reset-password?error=expired` : `${origin}/login?error=expired`,
    );

  // Supabase reports an expired or already-used link as query params rather
  // than a code, so there is nothing to exchange.
  if (searchParams.get('error') || searchParams.get('error_code')) {
    return failure();
  }

  try {
    const supabase = await createClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
      if (!error) return NextResponse.redirect(origin + (isRecovery ? '/auth/reset-password' : next));
    } else if (tokenHash && type && ['email', 'signup', 'magiclink', 'recovery', 'invite', 'email_change'].includes(type)) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error) return NextResponse.redirect(origin + (isRecovery ? '/auth/reset-password' : next));
    }
  } catch {
    // Fall through to the failure destination below.
  }

  return failure();
}
