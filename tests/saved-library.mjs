import assert from 'node:assert/strict';
import { bookmarkPages, loadLibrary, slugBatches } from '../src/lib/saved-library.ts';
import { mergePreferences, readPreferences } from '../src/lib/auth/preferences.ts';

for (const n of [0, 1, 60, 61, 100, 500, 501, 1201]) {
  const slugs = Array.from({ length: n }, (_, i) => 'article-' + String(i).padStart(4, '0'));
  const pages = await bookmarkPages(async after => {
    const index = after ? slugs.indexOf(after) + 1 : 0;
    return slugs.slice(index, index + 50).map(story_slug => ({ story_slug }));
  });
  assert.deepEqual(pages, slugs);
  const rows = await loadLibrary([...pages, ...pages], async batch => {
    assert.ok(batch.length <= 200);
    return slugBatches(batch).flatMap(group => {
      assert.ok(group.length <= 60);
      return group.map(slug => ({ slug, date: slug === slugs.at(-1) ? '2026-01-02' : '2026-01-01' }));
    });
  });
  assert.equal(rows.length, n);
  assert.equal(rows[0]?.slug, slugs.at(-1));
}
const long = Array.from({ length: 70 }, (_, i) => '界'.repeat(190) + i);
assert.deepEqual(slugBatches(long).flat(), long);
assert.ok(slugBatches(long).every(batch => encodeURIComponent(batch.join(',')).length <= 5400));
await assert.rejects(bookmarkPages(async () => [{ story_slug: 'repeat' }]), /Inconsistent/);
await assert.rejects(loadLibrary(Array.from({ length: 201 }, (_, i) => String(i)), async batch => {
  if (batch.includes('200')) throw new Error('timeout');
  return batch.map(slug => ({ slug, date: '2026-01-01' }));
}), /timeout/);
const account = { followed_labs: ['Remote'] };
const existing = Array.from({ length: 8 }, (_, i) => 'keyword' + i);
assert.deepEqual(mergePreferences({ followed_keywords: existing }, { keywords: ['guest'] }).followed_keywords, [...existing, 'guest']);
const stale = JSON.stringify({ labs: ['Local'] });
assert.deepEqual(readPreferences(account, stale).labs, ['Remote']);
assert.deepEqual(readPreferences(undefined, stale).labs, ['Local']);
assert.deepEqual(readPreferences(account, '{').labs, ['Remote']);
const pending = JSON.stringify({ labs: ['Draft'], pending: true, matchMode: 'any' });
assert.deepEqual(readPreferences(account, pending).labs, ['Draft']);
assert.equal(readPreferences(account, pending).pending, true);
assert.deepEqual(readPreferences(account, JSON.stringify({ pending: true, labs: [] })).labs, []);
console.log('Saved libraries, pagination, partial failures and preference recovery passed.');
