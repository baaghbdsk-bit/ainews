import { isDiscoverySource, publisherName } from '../publisher';
import { XMLParser } from 'fast-xml-parser';
import type { Story } from '@/lib/schemas/story';
import { canonicalizeUrl, slugify } from '@/lib/slug';
import { classifyStoryTopic } from './classify-topic';
import { DISCOVERY_QUERIES, buildGoogleNewsUrl } from '../discovery/google-news';

// Selected Google News discovery queries for the merged RSS feed.
// We skip the pure-policy / general AI queries that produce too much noise
// (ai-research, ai-funding, ai-policy, ai-general, ai-security) because those
// yield too many non-article / low-quality results.
const GOOGLE_NEWS_QUERY_IDS = [
  'anthropic-claude',
  'anthropic-claude-duet',
  'moonshot-kimi',
  'openai',
  'openai-gpt6-astra',
  'google-deepmind',
  'meta-ai',
  'deepseek',
  'mistral',
  'cohere',
  'hugging-face',
  'ai-tag-filtered',
];

const GOOGLE_NEWS_QUERIES = GOOGLE_NEWS_QUERY_IDS
  .map((id) => DISCOVERY_QUERIES.find((q) => q.id === id))
  .filter((q): q is (typeof DISCOVERY_QUERIES)[number] => Boolean(q))
  .map((q) => ({ name: `Google News — ${q.label}`, url: buildGoogleNewsUrl(q.query), topic: 'Products' as const }));

export type { Story };
export type Topic = Story['topic'];
type FeedSource = { name: string; url: string; topic: Topic };

export const FEEDS: FeedSource[] = [
  { name: 'OpenAI', url: 'https://openai.com/news/rss.xml', topic: 'Products' },
  { name: 'Google AI Blog', url: 'https://blog.google/technology/ai/rss/', topic: 'Research' },
  { name: 'Hugging Face', url: 'https://huggingface.co/blog/feed.xml', topic: 'Products' },
  { name: 'AWS Machine Learning', url: 'https://aws.amazon.com/blogs/machine-learning/feed/', topic: 'Dev Tools & Infra' },
  { name: 'NVIDIA AI', url: 'https://blogs.nvidia.com/feed/', topic: 'Dev Tools & Infra' },
  { name: 'The Batch (DeepLearning.AI)', url: 'https://www.deeplearning.ai/the-batch/feed/', topic: 'Research' },
  { name: 'Import AI', url: 'https://importai.substack.com/feed', topic: 'Research' },
  { name: 'VentureBeat AI', url: 'https://venturebeat.com/ai/feed/', topic: 'Products' },
  { name: 'MIT Technology Review', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed', topic: 'Research' },
  { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', topic: 'Products' },
  { name: 'The Verge AI', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', topic: 'Products' },
  { name: 'Anthropic News', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/anthropic-news.xml', topic: 'Products' },
  { name: 'Anthropic Research', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/anthropic-research.xml', topic: 'Research' },
  { name: 'Claude News', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/claude-news.xml', topic: 'Products' },
  { name: 'AI RSS Feeds (aggregator)', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/ai-rss-feeds-news.xml', topic: 'Products' },
  { name: 'Allen AI', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/allenai-news.xml', topic: 'Research' },
  { name: 'AISI Blog', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/aisi-blog.xml', topic: 'Policy' },
  { name: 'CETAS Research', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/cetas-research.xml', topic: 'Policy' },
  { name: 'Cohere Blog', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/cohere-blog.xml', topic: 'Products' },
  { name: 'Mistral News', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/mistral-news.xml', topic: 'Products' },
  { name: 'TLDR AI', url: 'https://raw.githubusercontent.com/alan-turing-institute/ai-rss-feeds/main/feeds/tldr-ai.xml', topic: 'Products' },
  { name: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', topic: 'Research' },
  { name: 'Apple Machine Learning Research', url: 'https://machinelearning.apple.com/rss.xml', topic: 'Research' },
  { name: 'Microsoft (AI & tech news)', url: 'https://blogs.microsoft.com/feed/', topic: 'Products' },
  { name: 'Meta News', url: 'https://about.fb.com/news/feed/', topic: 'Products' },
  { name: 'Mistral News (official)', url: 'https://mistral.ai/news/rss', topic: 'Products' },
  // Google News merged feeds — derived from DISCOVERY_QUERIES, filtered for quality.
  // Each query becomes a live Google News RSS search feed.
  ...GOOGLE_NEWS_QUERIES,
  // Real-time community trending signal (free Hacker News front-page AI stories).
  { name: 'Hacker News AI', url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40', topic: 'Products' },
];

const FETCH_TIMEOUT_MS = 6000;
// One retry absorbs transient upstream hiccups without letting a slow or dead
// feed stall the batch (all feeds load in parallel) for long.
const MAX_FETCH_ATTEMPTS = 2;
const RETRY_BACKOFF_MS = 400;
// Raw feed XML goes into the fetch Data Cache (unlike the in-memory `use cache`
// entries, it persists across serverless instances and deploys), so timeline
// reads never wait on 26 live upstream fetches. Stale entries refresh in the
// background; the cron ingest bypasses the cache with `{ fresh: true }` so it
// always reads live XML.
const FEED_REVALIDATE_SECONDS = 300;
// Large feeds (OpenAI, Hugging Face) carry thousands of historical entries;
// capping high keeps 4+ years of timeline depth while staying bounded.
const MAX_ITEMS_PER_FEED = 400;
// Timeline depth: ignore anything older than this many years.
const HISTORY_YEARS = 4;
// Global cap after cross-feed dedup. Six feeds x MAX_ITEMS_PER_FEED serialized
// roughly 700 KB into the timeline HTML; this keeps the shell small enough for
// the navigation to feel immediate while the seed + editorial stories keep the
// historical anchors intact.
const MAX_LIVE_STORIES = 150;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/** Returns today's date at midnight UTC for future-date validation. */
function todayMidnight(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
// Tag used to invalidate the merged timeline after an editorial publish.
export const AI_NEWS_TAG = 'ai-news';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
});

type RawItem = Record<string, unknown>;

function textOf(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object' && '#text' in value) {
    return textOf((value as Record<string, unknown>)['#text']);
  }
  return '';
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#038;/g, '&')
    .replace(/&eacute;/g, 'e')
    .replace(/&#8211;/g, '–')
    .replace(/&#8216;/g, '‘')
    .replace(/&#8217;/g, '’')
    .replace(/&#8220;/g, '“')
    .replace(/&#8221;/g, '”')
    .replace(/&#8230;/g, '…')
    .replace(/&#(\d+);/g, (_, code: string) => {
      try {
        return String.fromCodePoint(Number(code));
      } catch {
        return '';
      }
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  return input.slice(0, max - 1).trimEnd() + '…';
}

/** Short, deterministic hash of a URL so slugs stay unique across sources. */
function shortHash(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

/** Trim the "The post … appeared first on …" / "Continue reading" boilerplate
 *  that wraps many WordPress feed descriptions, so previews read cleanly. */
function stripFeedBoilerplate(input: string): string {
  let text = input;
  text = text.replace(/\s*The post .*? appeared first on .*?\.?\s*$/i, '');
  text = text.replace(/\s*\.{0,3}\s*(\(|)?(Continue reading|Read more)(…|\)|])?[^\s]*\.?\s*$/i, '');
  return text.trim();
}

/** Pick the longest of the candidate text fields (feeds scatter the real body
 *  across description / content:encoded / content), so a feed that only fills
 *  `content` still yields a substantive preview instead of the bare title. */
function bestSummaryText(item: RawItem): string {
  const candidates = [
    textOf(item['content:encoded']),
    textOf(item.content),
    textOf(item.description),
    textOf(item.summary),
  ];
  let best = '';
  for (const raw of candidates) {
    const cleaned = stripFeedBoilerplate(stripHtml(raw));
    if (cleaned.length > best.length) best = cleaned;
  }
  return best;
}

function toHttpsUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The item's lead image, straight from the feed when it ships one.
 *
 * Covers the three shapes publishers use: `<media:content medium="image">`
 * (with declared dimensions), `<enclosure type="image/*">`, and
 * `<media:thumbnail>`. Declared images smaller than the timeline tile are
 * skipped — feeds use those for tracking pixels and author avatars.
 */
function bestImageUrl(item: RawItem): string | null {
  const candidates: { url: unknown; width: unknown; height: unknown }[] = [];

  for (const raw of ([] as unknown[]).concat(item['media:content'] ?? [])) {
    if (raw && typeof raw === 'object') {
      const node = raw as Record<string, unknown>;
      const type = textOf(node['@_type']).toLowerCase();
      const medium = textOf(node['@_medium']).toLowerCase();
      if (type.startsWith('image/') || medium === 'image') {
        candidates.push({ url: node['@_url'], width: node['@_width'], height: node['@_height'] });
      }
    }
  }

  for (const raw of ([] as unknown[]).concat(item.enclosure ?? [])) {
    if (raw && typeof raw === 'object') {
      const node = raw as Record<string, unknown>;
      if (textOf(node['@_type']).toLowerCase().startsWith('image/')) {
        candidates.push({ url: node['@_url'], width: undefined, height: undefined });
      }
    }
  }

  for (const raw of ([] as unknown[]).concat(item['media:thumbnail'] ?? [])) {
    if (raw && typeof raw === 'object') {
      const node = raw as Record<string, unknown>;
      candidates.push({ url: node['@_url'], width: node['@_width'], height: node['@_height'] });
    }
  }

  const MIN_TILE_PX = 200;
  for (const candidate of candidates) {
    const url = toHttpsUrl(textOf(candidate.url));
    if (!url) continue;
    const width = Number(textOf(candidate.width));
    const height = Number(textOf(candidate.height));
    const declaredSmall =
      (Number.isFinite(width) && width > 0 && width < MIN_TILE_PX) ||
      (Number.isFinite(height) && height > 0 && height < MIN_TILE_PX);
    if (declaredSmall) continue;
    return url.slice(0, 1024);
  }
  return null;
}

function toIsoDate(raw: string): string | null {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function atomLink(entry: RawItem): string {
  const links = ([] as unknown[]).concat(entry.link ?? []);
  const objects = links.filter((l): l is Record<string, unknown> => typeof l === 'object' && l !== null);
  const alt = objects.find((l) => l['@_rel'] === 'alternate') ?? objects[0];
  return alt ? textOf(alt['@_href']) : textOf(entry.link);
}

export function extractItems(parsed: Record<string, unknown>): RawItem[] {
  const rss = parsed.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  if (channel?.item) return ([] as unknown[]).concat(channel.item) as RawItem[];

  const feed = parsed.feed as Record<string, unknown> | undefined;
  if (feed?.entry) return ([] as unknown[]).concat(feed.entry) as RawItem[];

  return [];
}

export const AI_RELEVANCE_PATTERN =
  /\b(?:ai|a\.i\.|artificial intelligence|machine learning|deep learning|neural|llm|llms|gpt(?:[-\s]?\d+)?|chatgpt|sora|openai|anthropic|claude|google deepmind|deepmind|gemini|llama|mistral|deepseek|qwen|kimi|grok|hugging ?face|transformer|diffusion|foundation model|reasoning model|language model|multimodal|agentic|ai agent|copilot|semiconductor|chip|chips|silicon|gpu|gpus|nvidia|amd|intel|tsmc|asml|blackwell|rubin|tpu|datacenter|data center|compute|aws|azure|vertex ai|cloud|quantum|cybersecurity|zero[- ]day|inference|pre-training|post-training|fine-tuning|rlhf|alignment|ai safety|ai act|robotics|autonomous)\b/i;

const NON_AI_STOCK_OR_FLUFF =
  /\b(?:24\/7 wall st|motley fool|zacks|investorplace|stock split|dividend yield|price target|buy or sell|should you buy|advertising business)\b/i;

/**
 * Filters out non-AI corporate/stock/consumer-tech noise so the database and
 * timeline stay strictly focused on AI, AI infrastructure, research, and policy.
 */
export function isAiRelevantStory(input: {
  title: string;
  summary?: string | null;
  source?: string | null;
}): boolean {
  const combined = `${input.title || ''} ${input.summary || ''} ${input.source || ''}`;
  if (NON_AI_STOCK_OR_FLUFF.test(combined)) return false;
  return AI_RELEVANCE_PATTERN.test(`${input.title || ''} ${input.summary || ''}`);
}

function normalizeItem(item: RawItem, feed: FeedSource): Story | null {
  let title = stripHtml(textOf(item.title));
  const link = toHttpsUrl(textOf(item.link) || atomLink(item));
  const dateRaw =
    textOf(item.pubDate) || textOf(item.published) || textOf(item.updated) || textOf(item['dc:date']);
  const eventDate = toIsoDate(dateRaw);
  const summary = bestSummaryText(item);

  if (!title || !link || !eventDate) return null;

  // Reject feed items dated in the future — some RSS feeds publish malformed
  // pubDate strings (e.g. "Oct 31" without a year defaults to current year,
  // which is ahead of today) or publisher clock errors. Keep the timeline honest.
  const eventDay = new Date(eventDate + 'T00:00:00Z');
  if (eventDay > todayMidnight()) return null;

  const publishedDate = eventDate;

  // The slug uses the publisher's own date, never the clamped one. Embedding
  // "today" made the URL of a future-dated post change every day, which broke
  // bookmarks, churned the sitemap, and stopped the row matching the slug
  // already stored in the database - which sent every article open down the
  // slow "re-fetch all the feeds" path.
  const slug = `${slugify(title).slice(0, 70)}-${publishedDate}-${shortHash(link)}`;

  // Strip trailing publisher tags (e.g. "- MarkTechPost", "- Semafor") and
  // clickbait prefixes ("Exclusive / ") so titles read cleanly everywhere.
  title = title
    .replace(/^(?:exclusive\s*\/\s*|exclusive:\s*|watch\s*:\s*)/i, '')
    .replace(/\s*\[\d{4}\]$/g, '')
    .trim();
  const trailingPublisher = title.match(/^(.{20,}?)\s+[-–—|]\s+([A-Z0-9][A-Za-z0-9.&'’\s/]{1,42})$/);
  if (trailingPublisher && trailingPublisher[2].split(/\s+/).length <= 5) {
    title = trailingPublisher[1].trim();
  }

  // Feeds sometimes publish title-only entries with no description/content.
  // Keep summary empty rather than baking in "announced via <Feed>" source noise.
  const thinSummary = !summary || summary.length < 20 || summary.toLowerCase() === title.toLowerCase();
  const resolvedSummary = thinSummary ? '' : summary;
  const source = publisherName(feed.name, link, stripHtml(textOf(item.source)));
  if (!isAiRelevantStory({ title, summary: resolvedSummary, source: isDiscoverySource(feed.name) ? '' : source })) {
    return null;
  }
  const topic = classifyStoryTopic({
    title,
    summary: resolvedSummary,
    fallbackTopic: feed.topic,
  });

  return {
    id: slug,
    slug,
    title: truncate(title, 255),
    summary: truncate(resolvedSummary, 1000),
    significance: buildSignificance(title, resolvedSummary, feed, eventDate),
    source,
    source_url: link,
    image_url: bestImageUrl(item),
    topic,
    event_date: eventDate,
    published_at: null,
    status: 'published',
  };
}

function firstMeaningfulSentence(summary: string, title: string): string {
  if (!summary) return '';
  const sentences = summary
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const titleNorm = normalize(title);
  for (const sentence of sentences) {
    const norm = normalize(sentence);
    if (norm.length < 40) continue;
    if (titleNorm && (norm === titleNorm || norm.startsWith(titleNorm))) continue;
    return truncate(sentence, 220).replace(/[.…]+$/, '');
  }
  const longest = sentences.slice().sort((a, b) => b.length - a.length)[0];
  return longest ? truncate(longest, 220).replace(/[.…]+$/, '') : '';
}

/** Compose a non-generic "why it matters" from the feed's own content. Lead with
 *  the strongest sentence from the summary, then attribute source + date. Falls
 *  back gracefully when the summary is thin. Kept short — a single, useful line. */
function buildSignificance(title: string, summary: string, feed: FeedSource, eventDate: string): string {
  const lead = firstMeaningfulSentence(summary, title);
  return lead || '';
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A single fetch attempt. Returns the body, or `null` when the response is
 *  definitive (bad status / too large / unparseable) — meaning a retry will not
 *  help. Returns `undefined` for transient failures so the caller can retry. */
async function fetchFeedXmlOnce(url: string, fresh: boolean): Promise<string | null | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9',
        'User-Agent': 'ainews-ingest/1.0',
      },
      ...(fresh
        ? { cache: 'no-store' as const }
        : { next: { revalidate: FEED_REVALIDATE_SECONDS, tags: [AI_NEWS_TAG] } }),
    });
    if (!res.ok) {
      // 5xx is worth one retry; 4xx is a permanent miss.
      return res.status >= 500 ? undefined : null;
    }

    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_RESPONSE_BYTES) return null;

    const body = await res.text();
    return body.length > MAX_RESPONSE_BYTES ? null : body;
  } catch (err) {
    // A timeout is expected on slow feeds — the feed is simply skipped, so
    // log it as a warning (a raw AbortError via console.error trips the
    // Next.js dev overlay without indicating a real failure).
    if (err instanceof Error && err.name === 'AbortError') {
      console.warn(`Feed timed out after ${FETCH_TIMEOUT_MS}ms: ${url}`);
    } else {
      console.error(`Failed to fetch feed ${url}:`, err);
    }
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeedXml(url: string, fresh: boolean): Promise<string | null> {
  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt++) {
    const result = await fetchFeedXmlOnce(url, fresh);
    if (result !== undefined) return result;
    if (attempt < MAX_FETCH_ATTEMPTS) await delay(RETRY_BACKOFF_MS * attempt);
  }
  console.warn(`Feed unavailable after ${MAX_FETCH_ATTEMPTS} attempts, skipping: ${url}`);
  return null;
}

const HN_AI_PATTERN =
  /\b(?:ai|artificial intelligence|openai|gpt(?:[-\s]?\d+)?|chatgpt|sora|anthropic|claude|gemini|deepmind|llm|llms|deepseek|llama|mistral|nvidia|machine learning|reasoning model|agentic)\b/i;

async function loadHackerNewsAiFeed(feed: FeedSource, fresh: boolean): Promise<Story[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'ainews-ingest/1.0' },
      ...(fresh
        ? { cache: 'no-store' as const }
        : { next: { revalidate: FEED_REVALIDATE_SECONDS, tags: [AI_NEWS_TAG] } }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{
        objectID?: string;
        title?: string;
        url?: string;
        points?: number;
        created_at?: string;
      }>;
    };
    const today = todayMidnight();
    const stories: Story[] = [];
    for (const hit of data.hits ?? []) {
      const title = (hit.title ?? '').trim();
      const link = (hit.url ?? '').trim();
      if (!title || !link || !link.startsWith('https://')) continue;
      if (!HN_AI_PATTERN.test(title)) continue;
      if ((hit.points ?? 0) < 40) continue;

      const parsedDate = hit.created_at ? new Date(hit.created_at) : null;
      const eventDate =
        parsedDate && !Number.isNaN(parsedDate.getTime())
          ? parsedDate.toISOString().slice(0, 10)
          : today.toISOString().slice(0, 10);
      if (new Date(eventDate + 'T00:00:00Z') > today) continue;

      const slug = `${slugify(title).slice(0, 70)}-${eventDate}-${shortHash(link)}`;
      const summary = `${title} — trending on Hacker News (${hit.points} points).`;
      const topic = classifyStoryTopic({ title, summary, fallbackTopic: feed.topic });
      stories.push({
        id: slug,
        slug,
        title: truncate(title, 255),
        summary: truncate(summary, 1000),
        significance: '',
        source: feed.name,
        source_url: link,
        image_url: null,
        topic,
        event_date: eventDate,
        published_at: null,
        status: 'published',
      });
    }
    return stories;
  } catch (err) {
    console.warn('Failed to fetch Hacker News AI feed:', err);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function loadFeed(
  feed: FeedSource,
  options: { fresh?: boolean } = {},
): Promise<Story[]> {
  if (feed.url.startsWith('https://hn.algolia.com/')) {
    return loadHackerNewsAiFeed(feed, options.fresh ?? false);
  }

  const xml = await fetchFeedXml(feed.url, options.fresh ?? false);
  if (!xml) return [];

  try {
    const parsed = parser.parse(xml) as Record<string, unknown>;
    const normalized = extractItems(parsed)
      .map((item) => normalizeItem(item, feed))
      .filter((s): s is Story => s !== null);
    const maxYear = normalized.reduce(
      (max, s) => Math.max(max, Number(s.event_date.slice(0, 4)) || 0),
      0,
    );
    const cutoffYear = maxYear ? maxYear - HISTORY_YEARS : 0;
    return normalized
      .filter((s) => Number(s.event_date.slice(0, 4)) >= cutoffYear)
      .slice(0, MAX_ITEMS_PER_FEED);
  } catch (err) {
    console.error(`Failed to parse feed ${feed.url}:`, err);
    return [];
  }
}

/**
 * Fetch recent AI news from public RSS/Atom feeds, newest first.
 * Failing feeds are skipped; returns an empty array if all fail.
 *
 * Cached so navigation to the timeline never waits on six upstream feeds.
 */
export async function fetchAiNews(): Promise<Story[]> {

  const results: Story[][] = await Promise.all(FEEDS.map((feed) => loadFeed(feed)));
  const seenUrls = new Set<string>();
  const seenTitles = new Map<string, Story>();
  const merged: Story[] = [];

  for (const batch of results) {
    for (const story of batch) {
      const urlKey = story.source_url ? canonicalizeUrl(story.source_url) : '';
      if (!urlKey || seenUrls.has(urlKey)) continue;
      seenUrls.add(urlKey);

      // Deduplicate syndicated/cross-outlet reprints of the exact same event.
      // Use the full normalized title (not just 5 sorted words — that could
      // falsely merge distinct stories about the same topic) plus the exact
      // date, so two genuinely different stories on the same day stay separate.
      const normTitle = story.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const titleKey = `${normTitle}|${story.event_date}`;

      const existing = seenTitles.get(titleKey);
      if (existing) {
        // If the new one has an image and existing does not, adopt the image
        if (!existing.image_url && story.image_url) existing.image_url = story.image_url;
        continue;
      }

      seenTitles.set(titleKey, story);
      merged.push(story);
    }
  }

  merged.sort((a, b) => b.event_date.localeCompare(a.event_date));
  return merged.slice(0, MAX_LIVE_STORIES);
}

