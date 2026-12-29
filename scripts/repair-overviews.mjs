// Dry run by default. Use --apply to requeue a bounded batch after deploying the new worker.
import { createClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseServiceRoleKey } from '../src/lib/env.ts';
import { isReaderArtifact, readyForHighlights, resolveCardSummary, sentences } from '../src/lib/overview.ts';
import { extractiveSummary } from '../src/lib/feeds/summarize.ts';

const apply = process.argv.includes('--apply');
const db = createClient(supabaseUrl(), supabaseServiceRoleKey(), { auth: { persistSession: false } });
const { data, error } = await db.from('stories')
  .select('id, title, summary, deck, body, source_url, updated_at, summary_attempts, enrich_attempts, llm_model')
  .eq('status', 'published').order('event_date', { ascending: false }).order('id').limit(100);
if (error) throw error;
const counts = { reviewed: data.length, full: 0, short: 0, held: 0, eligible: 0, updated: 0 };
for (const row of data) {
  if (readyForHighlights({ ...row, sourceUrl: row.source_url })) {
    counts.full++;
    continue;
  }
  const previous = resolveCardSummary(row);
  counts[previous ? 'short' : 'held']++;
  const invalidBody = row.body && sentences(row.body).every(isReaderArtifact);
  const replacement = invalidBody ? '' : extractiveSummary(row).deck;
  const improved = replacement.length > previous.length;
  const retryExtraction = row.source_url && (invalidBody || (!row.body && row.enrich_attempts > 0));
  if (!improved && !retryExtraction && !row.llm_model && !row.summary_attempts) continue;
  counts.eligible++;
  if (!apply) continue;
  const patch = { summary_attempts: 0, llm_model: null };
  if (improved) patch.deck = replacement;
  if (retryExtraction) patch.enrich_attempts = 0;
  if (retryExtraction && invalidBody) patch.body = null;
  const result = await db.from('stories').update(patch)
    .eq('id', row.id).eq('updated_at', row.updated_at).eq('status', 'published').select('id');
  if (result.error) throw result.error;
  counts.updated += result.data.length;
}
console.log({ apply, ...counts });
