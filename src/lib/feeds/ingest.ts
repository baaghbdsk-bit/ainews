import { isFullOverview, resolveCardSummary } from '../overview';
import { reviewArticle } from './editorial';
import { articleHost, publisherName } from '../publisher';
import { FEEDS, loadFeed, AI_NEWS_TAG, type Story } from './fetch-ai-news';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath, revalidateTag } from 'next/cache';
import { canonicalizeUrl } from '@/lib/slug';
import { extractCompany } from '@/lib/story-company';
import { STORIES_TAG } from '@/lib/cache-tags';
import { supabaseServiceRoleKey, supabaseUrl } from '@/lib/env';
import { isUniqueViolation } from '@/lib/supabase/api-guard';
import { extractArticle, fetchLeadImage } from './extract-article';
import { submitToIndexNow } from '@/lib/seo/indexnow';
import { extractiveSummary, summarizeArticle } from './summarize';
import { llmEnabled } from './llm';
import { areDuplicateStories } from '@/lib/story-dedup';
import { scoreDigestStory } from '@/lib/digest-priority';
import type { StoryDisplay } from '@/lib/timeline-shared';
import type { Database } from '@/lib/supabase/types';

// A story whose source can't be extracted (bot-blocked, client-rendered,
// paywalled) is retried this many times, then left alone so it can't starve
// the queue.
const ENRICH_RETRY_LIMIT = 3;
// Source pages are fetched in parallel; keep it polite and bounded.
const ENRICH_CONCURRENCY = 5;
// How many stories one run will try to enrich, unless overridden.
const DEFAULT_ENRICH_LIMIT = 25;

// Summaries hit a single provider (the LLM), so keep concurrency at 1 and pace
// requests to stay under free-tier rate limits. Give up on a row after a few
// attempts.
const SUMMARIZE_CONCURRENCY = 1;
const DEFAULT_SUMMARIZE_LIMIT = 25;
const SUMMARY_RETRY_LIMIT = 2;

// Lead images: pages are fetched in parallel (bounded), and a row that genuinely
// has no image drops out of the queue after a couple of tries.
const DEFAULT_IMAGES_LIMIT = 40;
const IMAGES_CONCURRENCY = 5;
const IMAGES_RETRY_LIMIT = 2;
// Feed-provided images cost no fetch, but each match is its own REST write, so
// the per-run budget keeps a first images-only pass from taking minutes.
const FEED_IMAGE_MATCH_LIMIT = 1000;
const FEED_IMAGE_WRITES_LIMIT = 150;
// A run that also enriches and summarizes is already spending its request
// budget, so it only tops up a few images; an images-only run takes the full
// batch.
const FULL_INGEST_IMAGES_LIMIT = 12;
// Stop a summarize pass after this many consecutive provider (LLM) failures.
const SUMMARY_PROVIDER_FAILURE_LIMIT = 3;
// Minimum gap between LLM calls (default ~13 requests/min, safe for a free tier).
const MIN_LLM_GAP_MS = (() => {
  const raw = Number(process.env.INGEST_SUMMARIZE_GAP_MS);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 4500;
})();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type Client = SupabaseClient<Database>;

type StoryInsert = {
  body: string;
  deck: string;
  slug: string;
  title: string;
  summary: string;
  significance: string;
  company: string | null;
  source: string;
  source_url: string;
  image_url: string | null;
  topic: Story['topic'];
  event_date: string;
  status: 'published';
  published_at: string | null;
};

/** Supabase client used only by the background job. Uses the service role, so
 *  the job can write rows (it bypasses RLS) without any browser key or user. */
function getSupabase(): Client {
  return createClient<Database>(supabaseUrl(), supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface IngestResult {
  fetched: number;
  held: number;
  checked: number;
  newItems: number;
  existing: number;
  enriched: number;
  remaining: number;
  /** Reader-facing summaries generated this run. */
  summarized: number;
  /** Published stories still waiting on a summary. */
  summaryRemaining: number;
  /** Lead images filled in this run (feed-provided or fetched from the page). */
  imagesFilled: number;
  /** Published stories still missing a lead image. */
  imagesRemaining: number;
  /** True when a source (or the LLM) throttled us; the queue should be retried. */
  rateLimited: boolean;
  errors: string[];
}

export interface IngestOptions {
  /** Skip fetching feeds and only run the article-enrichment pass. */
  enrichOnly?: boolean;
  /** Skip feed fetch and enrichment, and only (re)generate summaries. */
  summarizeOnly?: boolean;
  /** Only fill missing lead images (feed items first, then page og:image). */
  imagesOnly?: boolean;
  /** Cap on how many stories this run will try to enrich. */
  enrichLimit?: number;
  /** Cap on how many stories this run will try to summarize. */
  summarizeLimit?: number;
  /** Cap on how many pages this run will fetch while filling images. */
  imagesLimit?: number;
}

function enrichLimitFromEnv(): number {
  const raw = Number(process.env.INGEST_ENRICH_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_ENRICH_LIMIT;
}

function summarizeLimitFromEnv(): number {
  const raw = Number(process.env.INGEST_SUMMARIZE_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_SUMMARIZE_LIMIT;
}

function imagesLimitFromEnv(): number {
  const raw = Number(process.env.INGEST_IMAGES_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_IMAGES_LIMIT;
}

// Keep at most this many top stories per day in Supabase; lower-ranked
// un-voted/un-bookmarked stories are replaced when bigger AI news arrives.
const DAILY_STORY_CAP = 50;

function toDigestScorable(input: {
  slug: string;
  title: string;
  summary?: string | null;
  significance?: string | null;
  source?: string | null;
  source_url?: string | null;
  company?: string | null;
  topic?: Story['topic'] | string | null;
  event_date: string;
}): StoryDisplay {
  return {
    id: input.slug,
    slug: input.slug,
    title: input.title,
    summary: input.summary ?? '',
    significance: input.significance ?? '',
    source: input.source ?? '',
    sourceUrl: input.source_url ?? '',
    company: input.company ?? undefined,
    topic: (input.topic as Story['topic']) || 'Products',
    date: input.event_date,
    day: input.event_date.slice(8, 10),
    month: input.event_date.slice(5, 7),
    year: input.event_date.slice(0, 4),
    color: 'cyan',
  };
}

/**
 * Enforces the per-day story cap (`DAILY_STORY_CAP`). Protected stories
 * (any row with user upvotes or bookmarks) are never deleted; remaining slots
 * go to the highest-scoring stories for that day.
 */
async function applyDailyCapForInserts(
  supabase: Client,
  candidates: StoryInsert[],
  errors: string[],
): Promise<StoryInsert[]> {
  if (candidates.length === 0) return [];

  const byDate = new Map<string, StoryInsert[]>();
  for (const row of candidates) {
    const list = byDate.get(row.event_date) ?? [];
    list.push(row);
    byDate.set(row.event_date, list);
  }

  const accepted: StoryInsert[] = [];

  for (const [eventDate, dateCandidates] of byDate) {
    const { data: existingRows, error: exErr } = await supabase
      .from('stories')
      .select('id, slug, title, summary, significance, source, source_url, company, topic, event_date')
      .eq('status', 'published')
      .eq('event_date', eventDate);

    if (exErr || !existingRows) {
      accepted.push(...dateCandidates);
      continue;
    }

    if (existingRows.length + dateCandidates.length <= DAILY_STORY_CAP) {
      accepted.push(...dateCandidates);
      continue;
    }

    const existingSlugs = existingRows.map((r) => r.slug);
    const protectedSlugs = new Set<string>();
    if (existingSlugs.length > 0) {
      const [{ data: voted }, { data: saved }] = await Promise.all([
        supabase.from('story_vote_counts').select('story_slug').in('story_slug', existingSlugs),
        supabase.from('story_bookmarks').select('story_slug').in('story_slug', existingSlugs),
      ]);
      for (const v of voted ?? []) {
        if (v.story_slug) protectedSlugs.add(v.story_slug);
      }
      for (const b of saved ?? []) {
        if (b.story_slug) protectedSlugs.add(b.story_slug);
      }
    }

    const protectedExisting = existingRows.filter((r) => protectedSlugs.has(r.slug));
    const remainingSlots = Math.max(0, DAILY_STORY_CAP - protectedExisting.length);

    type RankedItem =
      | { kind: 'existing'; id: string; score: number }
      | { kind: 'new'; row: StoryInsert; score: number };

    const pool: RankedItem[] = [
      ...existingRows
        .filter((r) => !protectedSlugs.has(r.slug))
        .map((r) => ({
          kind: 'existing' as const,
          id: r.id,
          score: scoreDigestStory(toDigestScorable(r)),
        })),
      ...dateCandidates.map((row) => ({
        kind: 'new' as const,
        row,
        score: scoreDigestStory(toDigestScorable(row)),
      })),
    ].sort((a, b) => b.score - a.score);

    const winners = pool.slice(0, remainingSlots);
    const winnerExistingIds = new Set(
      winners.filter((w): w is Extract<RankedItem, { kind: 'existing' }> => w.kind === 'existing').map((w) => w.id),
    );
    const displacedIds = existingRows
      .filter((r) => !protectedSlugs.has(r.slug) && !winnerExistingIds.has(r.id))
      .map((r) => r.id);

    if (displacedIds.length > 0) {
      const { error: delErr } = await supabase.from('stories').delete().in('id', displacedIds);
      if (delErr) errors.push(`Failed to trim low-score stories for ${eventDate}: ${delErr.message}`);
    }

    for (const w of winners) {
      if (w.kind === 'new') accepted.push(w.row);
    }
  }

  return accepted;
}

/**
 * Fetch every feed -> normalize -> dedupe against already-published rows ->
 * insert new items -> extract article bodies for rows that still need one ->
 * revalidate the timeline.
 *
 * Free-tier safe: no LLM keys, no paid scheduler. Extraction is a plain fetch +
 * readability pass, and de-duplication is by canonical URL so repeated cron
 * runs are idempotent.
 */
export async function runIngest(options: IngestOptions = {}): Promise<IngestResult> {
  const errors: string[] = [];
  const supabase = getSupabase();

  let fetched = 0;
  let held = 0;
  let checked = 0;
  let existingCount = 0;
  let rateLimited = false;
  const budget = options.enrichLimit ?? enrichLimitFromEnv();
  let newItems = 0;
  const insertedSlugs: string[] = [];
  // Lead images seen in this run's feeds, keyed by canonical URL. Used to fill
  // tiles for rows ingested before images were captured, without refetching any
  // article page.
  let feedImages = new Map<string, string>();

  if (!options.enrichOnly && !options.summarizeOnly && !options.imagesOnly) {
    // 1. Fetch + normalize every feed into Stories.
    let rawStories: Story[] = [];
    for (const feed of FEEDS) {
      try {
        // The cron pass always reads live XML — it must see items the cached
        // timeline path would still serve stale.
        rawStories = rawStories.concat(await loadFeed(feed, { fresh: true }));
      } catch (err) {
        errors.push(`Failed to load feed ${feed.name}: ${(err as Error).message}`);
      }
    }

    // 2. Deduplicate across the run (by canonical URL), matching fetchAiNews.
    const seen = new Set<string>();
    const unique: Story[] = [];
    for (const s of rawStories) {
      const key = s.source_url ? canonicalizeUrl(s.source_url) : '';
      if (key && !seen.has(key)) {
        seen.add(key);
        unique.push(s);
      }
    }
    fetched = unique.length;

    for (const s of unique) {
      if (s.image_url && s.source_url) feedImages.set(canonicalizeUrl(s.source_url), s.image_url);
    }

    // 3. Skip anything already stored, regardless of status, so a draft can
    //    never be re-imported as a second published row.
    // Supabase/PostgREST caps a single select at 1000 rows, so page through
    // the whole table; otherwise dedup only sees the first page and re-imports
    // duplicates for any story beyond row 1000.
    const existing: { source_url: string; slug: string; title?: string; event_date?: string }[] = [];
    let existingErr: { message: string } | null = null;
    for (let from = 0; ; from += 1000) {
      const { data: page, error: pageErr } = await supabase
        .from('stories')
        .select('source_url, slug, title, event_date')
        .range(from, from + 999);
      if (pageErr) { existingErr = pageErr; break; }
      if (!page || page.length === 0) break;
      existing.push(...(page as { source_url: string; slug: string }[]));
      if (page.length < 1000) break;
    }
    if (existingErr) {
      errors.push(`Failed to read existing stories: ${existingErr.message}`);
      return {
        fetched,
        checked,
        held,
        newItems: 0,
        existing: 0,
        enriched: 0,
        remaining: 0,
        summarized: 0,
        summaryRemaining: 0,
        imagesFilled: 0,
        imagesRemaining: 0,
        rateLimited: false,
        errors,
      };
    }
    const existingUrls = new Set<string>(
      existing.map((r) => canonicalizeUrl(r.source_url)),
    );
    const existingSlugs = new Set<string>(
      existing.map((r) => r.slug),
    );
    const toInsert = unique.filter(s =>
      !existingUrls.has(canonicalizeUrl(s.source_url)) && !existingSlugs.has(s.slug));
    existingCount = fetched - toInsert.length;

    const candidateRows: StoryInsert[] = [];
    const byPublisher = new Map<string, typeof existing>();
    for (const item of existing) {
      const host = articleHost(item.source_url);
      if (!host) continue;
      const rows = byPublisher.get(host) ?? [];
      rows.push(item);
      byPublisher.set(host, rows);
    }
    const holds: Database['public']['Tables']['news_review_candidates']['Insert'][] = [];
    const pending = new Set<string>();
    // Keep prior editorial decisions intact and let new candidates advance through the budget.
    for (let start = 0; start < toInsert.length; start += 25) {
      const keys = toInsert.slice(start, start + 25).map(s => 'feed:' + s.slug);
      const { data, error } = await supabase.from('news_review_candidates')
        .select('dedupe_key,review_status,approved_for_publishing').in('dedupe_key', keys);
      if (error) {
        errors.push('Could not check editorial holds: ' + error.message);
        keys.forEach(key => pending.add(key));
      } else {
        for (const row of data) {
          if (row.review_status !== 'approved' || !row.approved_for_publishing) pending.add(row.dedupe_key);
        }
      }
    }
    const batch = toInsert.filter(s => !pending.has('feed:' + s.slug))
      .sort((a,b) => b.event_date.localeCompare(a.event_date) ||
        Number(Boolean(articleHost(b.source_url))) - Number(Boolean(articleHost(a.source_url))))
      .slice(0, budget);
    checked = batch.length;
    let next = 0;
    async function verifyNext() {
      while (next < batch.length) {
        const item = batch[next++];
        const result = await extractArticle(item.source_url, item.title);
        if (result.status === 'rate-limited') {
          rateLimited = true;
          continue;
        }
        const url = result.status === 'ok' ? result.finalUrl : item.source_url;
        const review = result.status === 'ok' ? reviewArticle(item.title, url, result.article.body) : null;
        if (result.status !== 'ok' || !review?.accepted) {
          const reasons = review?.reasons ?? ['article-unavailable-or-mismatched'];
          holds.push({
            dedupe_key: 'feed:' + item.slug, headline: item.title,
            original_url: articleHost(url) ? url : null,
            publisher: articleHost(url) ? publisherName('', url) : null,
            google_news_url: new URL(item.source_url).hostname === 'news.google.com' ? item.source_url : null,
            validation_status: 'held', hold_reason: reasons[0], reasons,
            source_evidence: { score: review?.score ?? 0, feed: item.source },
          });
          continue;
        }
        const canonical = canonicalizeUrl(url);
        if (existingUrls.has(canonical) || existingSlugs.has(item.slug)) {
          existingCount++;
          continue;
        }
        const host = articleHost(url);
        const outlet = byPublisher.get(host) ?? [];
        if (outlet.some(previous => previous.title && previous.event_date &&
          Math.abs(Date.parse(previous.event_date) - Date.parse(item.event_date)) <= 172800000 &&
          areDuplicateStories({title: previous.title, event_date: previous.event_date}, item))) {
          existingCount++;
          continue;
        }
        outlet.push({slug:item.slug, title:item.title, event_date:item.event_date, source_url:url});
        byPublisher.set(host, outlet);
        existingSlugs.add(item.slug);
        existingUrls.add(canonical);
        candidateRows.push({
          slug: item.slug, title: item.title, summary: review.deck, deck: review.deck,
          body: result.article.body, significance: review.deck,
          company: extractCompany({ title: item.title, summary: review.deck, source: review.source }) ?? null,
          source: review.source, source_url: url, image_url: result.article.imageUrl ?? item.image_url ?? null,
          topic: item.topic, event_date: item.event_date, status: 'published',
          published_at: item.published_at ?? null,
        });
      }
    }
    await Promise.all(Array.from({length: Math.min(batch.length, ENRICH_CONCURRENCY)}, verifyNext));
    held = holds.length;
    if (held) {
      const { error } = await supabase.from('news_review_candidates')
        .upsert(holds, { onConflict: 'dedupe_key', ignoreDuplicates: true });
      if (error) errors.push('Could not save editorial holds: ' + error.message);
    }
    const rows = await applyDailyCapForInserts(supabase, candidateRows, errors);

    if (rows.length > 0) {
      const { error: insertErr } = await supabase.from('stories').insert(rows);
      if (!insertErr) {
        newItems = rows.length;
        insertedSlugs.push(...rows.map((r) => r.slug));
      } else if (isUniqueViolation(insertErr)) {
        // One duplicate slug/URL must not discard the rest of the batch: retry
        // row by row and treat each conflict as an already-present story.
        const perRow = await insertStoriesIndividually(supabase, rows);
        newItems = perRow.inserted;
        insertedSlugs.push(...rows.slice(0, perRow.inserted).map((r) => r.slug));
        errors.push(...perRow.errors);
      } else {
        errors.push(`Insert failed: ${insertErr.message}`);
      }
    }
  }

  let enriched = 0;
  let remaining = 0;
  let summarized = 0;
  let summaryRemaining = 0;
  let imagesFilled = 0;
  let imagesRemaining = 0;

  // 5. Turn thin feed excerpts into real articles for rows that still need one.
  if (!options.summarizeOnly && !options.imagesOnly && budget > checked) {
    const enrich = await enrichStories(supabase, budget - checked, errors);
    enriched = enrich.enriched;
    remaining = enrich.remaining;
    rateLimited = rateLimited || enrich.rateLimited;
  }

  if (!options.enrichOnly && !options.imagesOnly) {
    const summary = await summarizeStories(
      supabase,
      options.summarizeLimit ?? summarizeLimitFromEnv(),
      errors,
    );
    summarized = summary.summarized;
    summaryRemaining = summary.remaining;
    rateLimited = rateLimited || summary.rateLimited;
  }

  // 7. Fill missing lead images: feed items first (free), then each page's
  //    og:image. A full ingest already holds the feeds in memory; an images-only
  //    run re-reads them.
  if (options.imagesOnly || (!options.enrichOnly && !options.summarizeOnly)) {
    if (options.imagesOnly) feedImages = await collectFeedImages(errors);
    const images = await fillImages(
      supabase,
      options.imagesOnly
        ? options.imagesLimit ?? imagesLimitFromEnv()
        : Math.min(options.imagesLimit ?? imagesLimitFromEnv(), FULL_INGEST_IMAGES_LIMIT),
      feedImages,
      errors,
    );
    imagesFilled = images.filled;
    imagesRemaining = images.remaining;
    rateLimited = rateLimited || images.rateLimited;
  }

  // 7b. Notify search engines in real time via IndexNow
  if (newItems > 0 && insertedSlugs.length > 0) {
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://app.neubench.workers.dev';
    const storyUrls = [`${siteUrl}/latest`, `${siteUrl}/trending`];
    submitToIndexNow(storyUrls).catch(() => {});
  }

  // 8. Tell the latest feed to re-resolve within the hour (only inside Next.js).
  try {
    revalidatePath('/latest');
    revalidateTag(AI_NEWS_TAG, 'max');
    // The timeline also reads published rows directly (getPublishedStories), which
    // is cached under STORIES_TAG — invalidate it too so new/updated decks show up.
    revalidateTag(STORIES_TAG, 'max');
  } catch {
    // Running outside the Next.js runtime (e.g. CLI/GitHub Actions) — skip.
  }

  return {
    fetched,
    newItems,
    checked,
    held,
    existing: existingCount,
    enriched,
    remaining,
    summarized,
    summaryRemaining,
    imagesFilled,
    imagesRemaining,
    rateLimited,
    errors,
  };
}

/**
 * Per-row fallback for a batch that hit a unique conflict. Returning the count
 * instead of throwing keeps one duplicate from failing an otherwise good run.
 */
async function insertStoriesIndividually(
  supabase: Client,
  rows: StoryInsert[],
): Promise<{ inserted: number; errors: string[] }> {
  let inserted = 0;
  const errors: string[] = [];

  for (const row of rows) {
    const { error } = await supabase.from('stories').insert(row);
    if (!error) {
      inserted++;
    } else if (isUniqueViolation(error)) {
      // Already imported by a concurrent run or a duplicate feed item.
      continue;
    } else {
      errors.push(`Insert failed for ${row.slug}: ${error.message}`);
    }
  }

  return { inserted, errors };
}

type PendingRow = {
  id: string;
  source_url: string | null;
  enrich_attempts: number;
  deck: string | null;
  title: string;
  summary: string;
  source: string;
};

async function enrichStories(
  supabase: Client,
  limit: number,
  errors: string[],
): Promise<{ enriched: number; remaining: number; rateLimited: boolean }> {
  const { data, error } = await supabase
    .from('stories')
    .select('id, source_url, enrich_attempts, deck, title, summary, source')
    .eq('status', 'published')
    .is('body', null)
    .lt('enrich_attempts', ENRICH_RETRY_LIMIT)
    .not('source_url', 'is', null)
    .order('event_date', { ascending: false })
    .limit(limit);

  if (error) {
    errors.push(`Failed to load enrichment queue: ${error.message}`);
    return { enriched: 0, remaining: 0, rateLimited: false };
  }

  const queue = (data ?? []) as PendingRow[];
  let cursor = 0;
  let enriched = 0;
  let rateLimited = false;

  const worker = async () => {
    while (cursor < queue.length) {
      const row = queue[cursor++];
      if (!row.source_url) continue;

      const outcome = await extractArticle(row.source_url, row.title);

      const review = outcome.status === 'ok' ? reviewArticle(row.title, outcome.finalUrl, outcome.article.body) : null;
      if (outcome.status === 'ok' && review?.accepted) {
        const fresh = review.deck;
        const previous = resolveCardSummary(row);
        const { error: updateErr } = await supabase
          .from('stories')
          .update({
            body: outcome.article.body,
            source_url: outcome.finalUrl,
            source: review.source,
            // An excerpt-only pass may have exhausted its retries before the article arrived.
            summary_attempts: 0,
            llm_model: null,
            ...(!articleHost(row.source_url) || fresh.length > previous.length ? { deck: fresh } : {}),
            // Re-derive with the freshly extracted body so the stored label
            // matches what read-time extraction used to produce.
            company:
              extractCompany({
                title: row.title,
                summary: fresh,
                body: outcome.article.body,
                source: review.source,
              }) ?? null,
            // The page was already fetched — keep its lead image when the feed
            // didn't provide one. Never clear an image that is already stored.
            ...(outcome.article.imageUrl ? { image_url: outcome.article.imageUrl } : {}),
          })
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to save body for ${row.id}: ${updateErr.message}`);
        else enriched++;
      } else if (outcome.status === 'rate-limited') {
        // The source is throttling us. Leave the row untouched (do not burn a
        // retry) so a later run can still extract it.
        rateLimited = true;
      } else {
        // Bump the attempt counter so a permanently un-extractable source
        // eventually drops out of the queue.
        const { error: bumpErr } = await supabase
          .from('stories')
          .update({ enrich_attempts: row.enrich_attempts + 1 })
          .eq('id', row.id);
        if (bumpErr) errors.push(`Failed to update attempts for ${row.id}: ${bumpErr.message}`);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(ENRICH_CONCURRENCY, queue.length) }, () => worker()),
  );

  const { count, error: countErr } = await supabase
    .from('stories')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'published')
    .is('body', null)
    .lt('enrich_attempts', ENRICH_RETRY_LIMIT)
    .not('source_url', 'is', null);
  if (countErr) errors.push(`Failed to count remaining: ${countErr.message}`);

  return { enriched, remaining: count ?? 0, rateLimited };
}

type ImageRow = {
  id: string;
  source_url: string | null;
  image_attempts: number;
};

/** Lead images from every feed, keyed by canonical URL (no page fetches). */
async function collectFeedImages(errors: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const feed of FEEDS) {
    try {
      for (const story of await loadFeed(feed, { fresh: true })) {
        if (story.image_url && story.source_url) {
          map.set(canonicalizeUrl(story.source_url), story.image_url);
        }
      }
    } catch (err) {
      errors.push(`Failed to load feed ${feed.name} for images: ${(err as Error).message}`);
    }
  }
  return map;
}

/**
 * Fills lead images for published rows that have none.
 *
 * Feed-provided images are applied first because they cost no fetch. What's left
 * is fetched page-by-page for `og:image` / `twitter:image`, and a page that has
 * no usable image is marked with an attempt so it drops out of the queue instead
 * of being refetched on every run.
 */
async function fillImages(
  supabase: Client,
  limit: number,
  feedImages: Map<string, string>,
  errors: string[],
): Promise<{ filled: number; remaining: number; rateLimited: boolean }> {
  let filled = 0;
  let rateLimited = false;

  if (feedImages.size > 0) {
    const { data, error } = await supabase
      .from('stories')
      .select('id, source_url, image_attempts')
      .eq('status', 'published')
      .is('image_url', null)
      .not('source_url', 'is', null)
      .order('event_date', { ascending: false })
      .limit(FEED_IMAGE_MATCH_LIMIT);
    if (error) {
      errors.push(`Failed to load the image queue: ${error.message}`);
    } else {
      let writes = 0;
      for (const row of (data ?? []) as ImageRow[]) {
        if (writes >= FEED_IMAGE_WRITES_LIMIT) break;
        if (!row.source_url) continue;
        const image = feedImages.get(canonicalizeUrl(row.source_url));
        if (!image) continue;
        const { error: updateErr } = await supabase
          .from('stories')
          .update({ image_url: image })
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to save feed image for ${row.id}: ${updateErr.message}`);
        else {
          filled++;
          writes++;
        }
      }
    }
  }

  const { data, error } = await supabase
    .from('stories')
    .select('id, source_url, image_attempts')
    .eq('status', 'published')
    .is('image_url', null)
    .not('source_url', 'is', null)
    .lt('image_attempts', IMAGES_RETRY_LIMIT)
    .order('event_date', { ascending: false })
    .limit(limit);

  if (error) {
    errors.push(`Failed to load the image fetch queue: ${error.message}`);
    return { filled, remaining: 0, rateLimited };
  }

  const queue = (data ?? []) as ImageRow[];
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      const row = queue[cursor++];
      if (!row.source_url) continue;
      const outcome = await fetchLeadImage(row.source_url);

      if (outcome.status === 'ok') {
        const attempts = row.image_attempts + 1;
        const { error: updateErr } = await supabase
          .from('stories')
          .update(
            outcome.imageUrl
              ? { image_url: outcome.imageUrl, image_attempts: attempts }
              : { image_attempts: attempts },
          )
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to save image for ${row.id}: ${updateErr.message}`);
        else if (outcome.imageUrl) filled++;
      } else if (outcome.status === 'rate-limited') {
        // The publisher is throttling us: leave the row untouched so a later run
        // can still read it, and don't burn a retry.
        rateLimited = true;
      } else {
        const { error: bumpErr } = await supabase
          .from('stories')
          .update({ image_attempts: row.image_attempts + 1 })
          .eq('id', row.id);
        if (bumpErr) errors.push(`Failed to update image attempts for ${row.id}: ${bumpErr.message}`);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(IMAGES_CONCURRENCY, queue.length) }, () => worker()),
  );

  const { count, error: countErr } = await supabase
    .from('stories')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'published')
    .is('image_url', null)
    .lt('image_attempts', IMAGES_RETRY_LIMIT);
  if (countErr) errors.push(`Failed to count stories missing images: ${countErr.message}`);

  return { filled, remaining: count ?? 0, rateLimited };
}

type SummaryRow = {
  id: string;
  source_url: string;
  title: string;
  summary: string;
  significance: string;
  body: string | null;
  source: string;
  summary_attempts: number;
  llm_model: string | null;
  deck: string | null;
};

async function summarizeStories(
  supabase: Client,
  limit: number,
  errors: string[],
): Promise<{ summarized: number; remaining: number; rateLimited: boolean }> {
  const llmAvailable = llmEnabled();

  // Without a key every waiting row just needs a deck; with a key, rows whose
  // deck was built by the extractive fallback are eligible for an LLM upgrade.
  const needsSummary = llmAvailable ? 'deck.is.null,llm_model.is.null' : null;

  let queue = supabase
    .from('stories')
    .select('id, title, summary, significance, body, source, source_url, summary_attempts, llm_model, deck')
    .eq('status', 'published')
    .lt('summary_attempts', SUMMARY_RETRY_LIMIT);
  queue = needsSummary ? queue.or(needsSummary) : queue.is('deck', null);

  const { data, error } = await queue
    .order('summary_attempts', { ascending: true })
    .order('event_date', { ascending: false })
    .limit(limit);

  if (error) {
    errors.push(`Failed to load summary queue: ${error.message}`);
    return { summarized: 0, remaining: 0, rateLimited: false };
  }

  const rows = ((data ?? []) as SummaryRow[]).sort((a, b) => {
    const scoreA = scoreDigestStory(toDigestScorable({ ...a, slug: a.id, event_date: '' }));
    const scoreB = scoreDigestStory(toDigestScorable({ ...b, slug: b.id, event_date: '' }));
    return scoreB - scoreA;
  });
  const llmTopLimit = (() => {
    const raw = Number(process.env.INGEST_LLM_TOP_LIMIT);
    return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 50;
  })();
  let llmCallsUsed = 0;
  let cursor = 0;
  let summarized = 0;
  let rateLimited = false;
  // If the LLM provider is unreachable or rejects us, stop calling it and fall
  // back to the zero-cost extractive summarizer for remaining deckless rows.
  let providerFailures = 0;
  let providerDown = false;
  let lastCallAt = 0;

  const worker = async () => {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      const hasMaterial = Boolean(articleHost(row.source_url) && row.body);
      const useLlm = hasMaterial && llmAvailable && !providerDown && llmCallsUsed < llmTopLimit;

      if (useLlm) {
        const wait = lastCallAt + MIN_LLM_GAP_MS - Date.now();
        if (wait > 0) await sleep(wait);
        lastCallAt = Date.now();
        llmCallsUsed++;
      }

      const input = {
        title: row.title,
        summary: row.body ? undefined : row.summary,
        body: row.body,
        source: row.source,
      };
      const outcome = useLlm ? await summarizeArticle(input) : extractiveSummary(input);
      const now = new Date().toISOString();

      if (outcome.rateLimited) {
        rateLimited = true;
        providerDown = true;
      }
      if (outcome.providerFailed && ++providerFailures >= SUMMARY_PROVIDER_FAILURE_LIMIT) providerDown = true;

      const previous = resolveCardSummary({ title: row.title, deck: row.deck });
      const improve = hasMaterial && Boolean(outcome.deck) && (Boolean(outcome.model) ||
        (!isFullOverview(previous) && outcome.deck.length > previous.length));
      const retryLater = outcome.rateLimited || outcome.providerFailed || (hasMaterial && llmAvailable && !useLlm);
      if (!improve && retryLater) continue;

      const { error: updateErr } = await supabase.from('stories').update({
        ...(improve ? {
          deck: outcome.deck,
          llm_model: outcome.model,
          llm_generated_at: now,
        } : {}),
        ...(!retryLater ? {
          summary_attempts: !hasMaterial || outcome.insufficientEvidence ? SUMMARY_RETRY_LIMIT : row.summary_attempts + 1,
        } : {}),
      }).eq('id', row.id);
      if (updateErr) errors.push('Failed to save overview for ' + row.id + ': ' + updateErr.message);
      else if (improve) summarized++;
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(SUMMARIZE_CONCURRENCY, rows.length) }, () => worker()),
  );

  let countQuery = supabase
    .from('stories')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'published')
    .lt('summary_attempts', SUMMARY_RETRY_LIMIT);
  countQuery = needsSummary ? countQuery.or(needsSummary) : countQuery.is('deck', null);
  const { count, error: countErr } = await countQuery;
  if (countErr) errors.push(`Failed to count summaries remaining: ${countErr.message}`);

  return { summarized, remaining: count ?? 0, rateLimited };
}
