import assert from 'node:assert/strict';
import { createServerClient } from '@supabase/ssr';
import { confirmedUser, isAdmin, isEditor } from '../src/lib/auth/editor.ts';
import { registration, requestConfirmation, returnPath } from '../src/lib/auth/registration.ts';
import { mergePreferences } from '../src/lib/auth/preferences.ts';

const email = 'reader@example.invalid';
const verified = { email, email_confirmed_at: '2026-01-01T00:00:00Z' };
const admin = { ...verified, app_metadata: { role: 'admin' } };
const editor = { ...verified, app_metadata: { role: 'editor' } };
assert.equal(isAdmin(admin), true);
assert.equal(isEditor(admin), true);
assert.equal(isAdmin(editor), false);
assert.equal(isEditor(editor), true);
for (const user of [null, verified, { ...verified, user_metadata: { role: 'admin' } },
  { ...admin, email_confirmed_at: null, user_metadata: { neubench_email_verified: true } }]) {
  assert.equal(isAdmin(user), false);
  assert.equal(isEditor(user), false);
}
assert.equal(confirmedUser({ email, user_metadata: { neubench_email_verified: true } }), null);
for (const path of ['/login', '/signup', '//other.invalid', '/\\other.invalid', 'https://other.invalid', '/api/bookmarks', '/auth/callback']) {
  assert.equal(returnPath(path), '/latest');
}
assert.equal(returnPath('/latest?mode=foryou'), '/latest?mode=foryou');
assert.equal(returnPath('/auth/reset-password'), '/auth/reset-password');
const prefs = mergePreferences({ followed_labs: ['A'], followed_match_mode: 'any' }, { labs: ['B', 'A'], keywords: ['model'], topics: ['Research'] });
assert.deepEqual(prefs, { followed_labs: ['A', 'B'], followed_topics: ['Research'], followed_keywords: ['model'], followed_match_mode: 'any' });

const input = { email, password: 'fixture-password', fullName: 'Example Reader' };
for (const invalid of [{ ...input, email_confirm: true }, { ...input, password: 'short' }, { ...input, role: 'admin' }, { action: 'resend', email: 'invalid' }]) {
  assert.equal(registration.safeParse(invalid).success, false);
}

const callback = 'https://reader.invalid/auth/callback';
const requests = [];
const cookies = new Map();
const client = createServerClient('https://auth.example.invalid', 'test-anon', {
  cookies: {
    getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
    setAll: entries => entries.forEach(({ name, value }) => cookies.set(name, value)),
  },
  global: {
    fetch: async (url, init) => {
      requests.push({ url: new URL(url), body: JSON.parse(init.body) });
      return Response.json({ id: 'reader', email, identities: [] });
    },
  },
});
assert.equal(await requestConfirmation(client.auth, registration.parse(input), callback), 202);
assert.equal(await requestConfirmation(client.auth, registration.parse({ email, action: 'resend' }), callback), 202);
assert.deepEqual(requests.map(r => r.url.pathname), ['/auth/v1/signup', '/auth/v1/resend']);
for (const { url, body } of requests) {
  assert.ok(url.searchParams.get('redirect_to').startsWith(callback));
  assert.ok(body.code_challenge);
  assert.equal(body.email_confirm, undefined);
}
assert.ok([...cookies.keys()].some(name => name.includes('code-verifier')));
assert.deepEqual(requests[0].body.data, { full_name: input.fullName });
assert.equal(requests[1].body.type, 'signup');
assert.equal(requests[1].body.password, undefined);
for (const [error, expected] of [[{ code: 'user_already_exists' }, 202], [{ status: 429 }, 429], [{ code: 'weak_password' }, 422], [{ status: 500 }, 503]]) {
  assert.equal(await requestConfirmation({ signUp: async () => ({ error }) }, input, callback), expected);
}
let signedOut = false;
assert.equal(await requestConfirmation({
  signUp: async () => ({ data: { session: {} } }),
  signOut: async () => { signedOut = true; },
}, input, callback), 503);
assert.equal(signedOut, true);
console.log('Registration, resend, redirects, preferences and authorization tests passed.');
