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
import { areDuplicateStories, deduplicateStories } from '@/lib/story-dedup';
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
const SUMMARY_RETRY_LIMIT = 4;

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
    const toInsert = deduplicateStories(unique).filter((s) => {
      if (existingUrls.has(canonicalizeUrl(s.source_url))) return false;
      if (existingSlugs.has(s.slug)) return false;
      return !existing.some((ex) => {
        if (!ex.title || !ex.event_date || !s.event_date) return false;
        const diffDays = Math.abs(
          (new Date(ex.event_date).getTime() - new Date(s.event_date).getTime()) / (1000 * 60 * 60 * 24)
        );
        return diffDays <= 2 && areDuplicateStories({ title: ex.title, event_date: ex.event_date }, s);
      });
    });

    // 4. Insert only the new rows (service role bypasses RLS). The company
    //    label is derived once here; enrichStories re-derives it with the body
    //    after extraction, mirroring what read-time extraction used to do.
    const candidateRows: StoryInsert[] = toInsert.map((s) => ({
      slug: s.slug,
      title: s.title,
      summary: s.summary,
      significance: s.significance,
      company: extractCompany({ title: s.title, summary: s.summary, source: s.source }) ?? null,
      source: s.source,
      source_url: s.source_url,
      image_url: s.image_url ?? null,
      topic: s.topic,
      event_date: s.event_date,
      status: 'published',
      published_at: s.published_at ?? null,
    }));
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
  let rateLimited = false;

  // 5. Turn thin feed excerpts into real articles for rows that still need one.
  if (!options.summarizeOnly && !options.imagesOnly) {
    const enrich = await enrichStories(supabase, options.enrichLimit ?? enrichLimitFromEnv(), errors);
    enriched = enrich.enriched;
    remaining = enrich.remaining;
    rateLimited = rateLimited || enrich.rateLimited;
  }

  // 6. Generate reader-facing summaries (deck / key points / brief) from the
  //    stored body, upgrading extractive decks to LLM ones once a key exists.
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
    existing: fetched - newItems,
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
    .select('id, source_url, enrich_attempts, title, summary, source')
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

      const outcome = await extractArticle(row.source_url);

      if (outcome.status === 'ok') {
        const { error: updateErr } = await supabase
          .from('stories')
          .update({
            body: outcome.article.body,
            // Re-derive with the freshly extracted body so the stored label
            // matches what read-time extraction used to produce.
            company:
              extractCompany({
                title: row.title,
                summary: row.summary,
                body: outcome.article.body,
                source: row.source,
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
  title: string;
  summary: string;
  significance: string;
  body: string | null;
  source: string;
  summary_attempts: number;
  llm_model: string | null;
  deck: string | null;
};

/**
 * Generates a reader-facing summary for each story that still needs one. When
 * an LLM API key is configured the LLM writes a deck, key points, a
 * "why it matters" line, and a professional brief grounded on the stored body;
 * otherwise the zero-cost extractive fallback fills `deck`. Rows that already
 * have an extractive deck are re-visited (and upgraded) once a key appears,
 * bounded by `summary_attempts`.
 */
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
    .select('id, title, summary, significance, body, source, summary_attempts, llm_model, deck')
    .eq('status', 'published')
    .lt('summary_attempts', SUMMARY_RETRY_LIMIT);
  queue = needsSummary ? queue.or(needsSummary) : queue.is('deck', null);

  // Rows with no deck at all come first (a missing deck is a visible gap on the
  // timeline) and then newest-first. Without an LLM key every candidate is
  // deckless, so this ordering only matters once a key exists and there are both
  // missing decks and extractive decks eligible for an upgrade.
  const { data, error } = await queue
    .order('deck', { ascending: true, nullsFirst: true })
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
      const useLlm = llmAvailable && !providerDown && llmCallsUsed < llmTopLimit;

      if (useLlm) {
        const wait = lastCallAt + MIN_LLM_GAP_MS - Date.now();
        if (wait > 0) await sleep(wait);
        lastCallAt = Date.now();
        llmCallsUsed++;
      }

      const input = {
        title: row.title,
        summary: row.summary,
        significance: row.significance,
        body: row.body,
        source: row.source,
      };
      const outcome = useLlm ? await summarizeArticle(input) : extractiveSummary(input);
      const now = new Date().toISOString();

      if (outcome.model) {
        const { error: updateErr } = await supabase
          .from('stories')
          .update({
            ...(outcome.cleanTitle && outcome.cleanTitle !== row.title
              ? { title: outcome.cleanTitle }
              : {}),
            deck: outcome.deck,
            key_points: outcome.keyPoints,
            why_it_matters: outcome.whyItMatters,
            brief: outcome.brief,
            llm_model: outcome.model,
            llm_generated_at: now,
            summary_attempts: row.summary_attempts + 1,
          })
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to save summary for ${row.id}: ${updateErr.message}`);
        else summarized++;
        continue;
      }

      if (outcome.rateLimited) {
        // The provider is throttling us. Save the zero-cost extractive summary if
        // the row has no deck, without bumping the attempt counter so it can be
        // upgraded later.
        rateLimited = true;
        if (!row.deck && outcome.deck) {
          const { error: updateErr } = await supabase
            .from('stories')
            .update({
              deck: outcome.deck,
              key_points: outcome.keyPoints,
              why_it_matters: outcome.whyItMatters,
              brief: outcome.brief,
              llm_generated_at: now,
            })
            .eq('id', row.id);
          if (updateErr) errors.push(`Failed to save fallback deck for ${row.id}: ${updateErr.message}`);
          else summarized++;
        }
        continue;
      }

      if (outcome.providerFailed) {
        // The LLM is enabled but unreachable/rejecting us: leave the attempt
        // budget alone, backfill the extractive summary if needed, and switch
        // remaining rows to zero-cost extractive once the provider is down.
        if (++providerFailures >= SUMMARY_PROVIDER_FAILURE_LIMIT) providerDown = true;
        if (!row.deck && outcome.deck) {
          const { error: updateErr } = await supabase
            .from('stories')
            .update({
              deck: outcome.deck,
              key_points: outcome.keyPoints,
              why_it_matters: outcome.whyItMatters,
              brief: outcome.brief,
              llm_generated_at: now,
            })
            .eq('id', row.id);
          if (updateErr) errors.push(`Failed to save fallback deck for ${row.id}: ${updateErr.message}`);
          else summarized++;
        }
        continue;
      }

      // LLM not in play (no key or top-limit reached): save extractive summary
      // for deckless rows; skip bumping attempts if we only skipped LLM to save cost.
      if (!row.deck && outcome.deck) {
        const { error: updateErr } = await supabase
          .from('stories')
          .update({
            deck: outcome.deck,
            key_points: outcome.keyPoints,
            why_it_matters: outcome.whyItMatters,
            brief: outcome.brief,
            llm_model: null,
            llm_generated_at: now,
            ...(llmAvailable ? {} : { summary_attempts: row.summary_attempts + 1 }),
          })
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to save summary for ${row.id}: ${updateErr.message}`);
        else summarized++;
      } else if (!llmAvailable) {
        const { error: updateErr } = await supabase
          .from('stories')
          .update({ summary_attempts: row.summary_attempts + 1 })
          .eq('id', row.id);
        if (updateErr) errors.push(`Failed to update summary attempts for ${row.id}: ${updateErr.message}`);
      }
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
