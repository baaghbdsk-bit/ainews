'use client';

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import type { TimelineStoryDisplay } from '@/lib/timeline';
import { AccountButton } from '@/components/auth/account-button';
import { BookmarkButton, ShareButton, UpvoteButton } from '@/components/story-actions';
import { useVoteMirror } from '@/components/story-actions/vote-store';
import { useAuth } from '@/lib/auth/store';
import { createClient } from '@/lib/supabase/client';
import { scoreDigestStory, selectDigestHighlights } from '@/lib/digest-priority';
import { deduplicateStories } from '@/lib/story-dedup';
import { extractCompany } from '@/lib/story-company';
import { colorForTopic } from '@/lib/story-colors';
import { NeubenchSpinner } from '@/components/loading';
import { FilterSelect, type FilterOption } from '@/components/filter-select';
import {
  cleanTitleEditorial,
  detectRealEntityEditorial,
  extractImpactChips,
  generateFiveSecondDayPoints,
  generateFiveToEightLineOverviewEditorial,
} from '@/lib/editorial-overview';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Filter,
  Sparkles,
  Zap,
  Search,
  X,
  Layers,
  ArrowRight,
  TrendingUp,
  BarChart2,
  BookmarkCheck,
} from 'lucide-react';

const MONTHS = [
  { name: 'Jan', fullName: 'January' },
  { name: 'Feb', fullName: 'February' },
  { name: 'Mar', fullName: 'March' },
  { name: 'Apr', fullName: 'April' },
  { name: 'May', fullName: 'May' },
  { name: 'Jun', fullName: 'June' },
  { name: 'Jul', fullName: 'July' },
  { name: 'Aug', fullName: 'August' },
  { name: 'Sep', fullName: 'September' },
  { name: 'Oct', fullName: 'October' },
  { name: 'Nov', fullName: 'November' },
  { name: 'Dec', fullName: 'December' },
];

const COMPANY_OPTIONS: FilterOption[] = [
  { value: 'all', label: 'All Companies' },
  { value: 'OpenAI', label: 'OpenAI', tone: '#34d399' },
  { value: 'Google', label: 'Google / DeepMind', tone: '#60a5fa' },
  { value: 'Anthropic', label: 'Anthropic', tone: '#fb923c' },
  { value: 'Meta', label: 'Meta', tone: '#c9d0d5' },
  { value: 'NVIDIA', label: 'NVIDIA', tone: '#a3e635' },
  { value: 'DeepSeek', label: 'DeepSeek', tone: '#3fb27f' },
  { value: 'Mistral', label: 'Mistral AI', tone: '#fbbf24' },
  { value: 'Apple', label: 'Apple', tone: '#f8fafc' },
];

const CATEGORY_OPTIONS: FilterOption[] = [
  { value: 'all', label: 'All Categories' },
  { value: 'Models', label: 'Models', tone: '#c4b5fd' },
  { value: 'Dev Tools & Infra', label: 'Dev Tools & Infra', tone: '#4ade80' },
  { value: 'Research', label: 'Research', tone: '#f472b6' },
  { value: 'Policy', label: 'Policy', tone: '#f87171' },
  { value: 'Business', label: 'Business', tone: '#fde047' },
  { value: 'Robotics', label: 'Robotics', tone: '#f3c26b' },
  { value: 'Products', label: 'Products', tone: '#7dd3fc' },
];


const SUPABASE_REST_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jteilddgdspedwpmjefa.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp0ZWlsZGRnZHNwZWR3cG1qZWZhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MjIxNjAsImV4cCI6MjEwNzM5ODE2MH0.N-2qmOoZWf9ToQ2ZBT5w5C_GeASd8gOQzSmviwbzJUc';

const MODEL_BENCHMARK_REGEX =
  /\b(?:gpt(?:[-\s]?\d+(?:\.\d+)?)?|chatgpt|claude|gemini|deepseek|llama|mistral|grok|qwen|kimi)\b/i;

function isModelStoryForBenchmarks(story: { title: string; topic?: string }): boolean {
  return story.topic === 'Models' || MODEL_BENCHMARK_REGEX.test(story.title || '');
}

const FOLLOW_LABS = ['OpenAI', 'Google', 'Anthropic', 'Meta', 'NVIDIA', 'DeepSeek', 'Mistral', 'Apple'] as const;
const FOLLOW_TOPICS = ['Models', 'Products', 'Research', 'Dev Tools & Infra', 'Policy', 'Business', 'Robotics'] as const;

const TIMELINE_TOPICS = [
  'Models',
  'Products',
  'Business',
  'Research',
  'Policy',
  'Dev Tools & Infra',
] as const satisfies readonly TimelineStoryDisplay['topic'][];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTimelineTopic(value: unknown): value is TimelineStoryDisplay['topic'] {
  return typeof value === 'string' && TIMELINE_TOPICS.some((topic) => topic === value);
}

function isTimelineStoryDisplay(value: unknown): value is TimelineStoryDisplay {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.slug === 'string' &&
    typeof value.title === 'string' &&
    typeof value.summary === 'string' &&
    typeof value.significance === 'string' &&
    typeof value.source === 'string' &&
    typeof value.sourceUrl === 'string' &&
    isTimelineTopic(value.topic) &&
    typeof value.date === 'string' &&
    typeof value.day === 'string' &&
    typeof value.month === 'string' &&
    typeof value.year === 'string' &&
    typeof value.color === 'string'
  );
}

function mapDirectStory(row: unknown, fallbackDate: string): TimelineStoryDisplay | null {
  if (!isRecord(row)) return null;

  const slug = typeof row.slug === 'string' ? row.slug : '';
  const date = typeof row.event_date === 'string' ? row.event_date : fallbackDate;
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const monthIndex = dateParts ? Number(dateParts[2]) - 1 : -1;
  const topic = isTimelineTopic(row.topic) ? row.topic : null;
  if (!slug || !dateParts || !MONTHS[monthIndex] || !topic) return null;
  if (
    typeof row.title !== 'string' ||
    typeof row.source !== 'string' ||
    typeof row.source_url !== 'string'
  ) {
    return null;
  }

  const summary =
    typeof row.summary === 'string'
      ? row.summary
      : typeof row.deck === 'string'
        ? row.deck
        : '';
  const story: TimelineStoryDisplay = {
    id: typeof row.id === 'string' ? row.id : slug,
    slug,
    title: row.title,
    summary,
    significance: typeof row.significance === 'string' ? row.significance : '',
    source: row.source,
    sourceUrl: row.source_url,
    company:
      typeof row.company === 'string'
        ? row.company
        : extractCompany({ title: row.title, summary, source: row.source }),
    imageUrl: typeof row.image_url === 'string' ? row.image_url : null,
    deck: typeof row.deck === 'string' ? row.deck : null,
    keyPoints: Array.isArray(row.key_points)
      ? row.key_points.filter((point): point is string => typeof point === 'string')
      : null,
    whyItMatters: typeof row.why_it_matters === 'string' ? row.why_it_matters : null,
    topic,
    date,
    day: String(Number(dateParts[3])),
    month: MONTHS[monthIndex].name,
    year: dateParts[1],
    color: colorForTopic(topic),
    upvoteCount: 0,
  };
  return isTimelineStoryDisplay(story) ? story : null;
}

async function fetchDirectFromSupabase(dateStr: string, limit = 50): Promise<TimelineStoryDisplay[]> {
  try {
    const cols =
      'id,slug,title,summary,significance,deck,key_points,why_it_matters,company,image_url,source,source_url,topic,event_date,published_at,status,updated_at';
    const url = `${SUPABASE_REST_URL}/rest/v1/stories?select=${cols}&status=eq.published&event_date=eq.${dateStr}&order=id.desc&limit=${limit}`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    if (!res.ok) return [];
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows
      .map((row) => mapDirectStory(row, dateStr))
      .filter((story): story is TimelineStoryDisplay => story !== null);
  } catch (err) {
    console.warn('Client Supabase direct fetch failed:', err);
    return [];
  }
}

/* ==========================================================================
   Title & Text Sanitizers (Zero Publisher Pollution)
   ========================================================================== */

/**
 * Strips publisher suffixes, domain names, URLs, bracketed years, and noise.
 * Example:
 * "OpenAI launches GPT-6 Cyber as its models help find 81 Firefox flaws - news.lavx.hu"
 * -> "OpenAI launches GPT-6 Cyber as its models help find 81 Firefox flaws"
 */
export function cleanTitleOnly(rawTitle: string): string {
  if (!rawTitle) return '';
  let title = rawTitle.trim();

  // Strip URLs
  title = title.replace(/https?:\/\/\S+/gi, '');

  // Strip bracketed year e.g. [2026]
  title = title.replace(/\s*\[\d{4}\]/g, '');

  // Strip trailing publisher after " - ", " – ", " — ", or " | "
  title = title.replace(/\s*[-–—|]\s*([A-Za-z0-9-]+\.[a-z]{2,}(?:\/\S*)?|[A-Za-z0-9\s&.',’()]+)$/i, (match, p1) => {
    const trimmed = p1.trim();
    if (
      /\.[a-z]{2,}/i.test(trimmed) ||
      trimmed.length <= 36 ||
      /news|times|post|herald|journal|tribune|wire|daily|insider|tech|bloomberg|reuters|verge|crunch|forbes|cnbc|wired|gizmodo|zdnet|ars|finance|global|unite|buzz|seeking alpha|stocktwits|aol|rappler|gasgoo|fello ai|oncodaily|invenglobal/i.test(trimmed)
    ) {
      return '';
    }
    return match;
  });

  // Strip trailing domain or publisher without hyphen (e.g. "exploits news.lavx.hu" -> "exploits")
  title = title.replace(/\s+([a-zA-Z0-9-]+\.(?:com|org|net|hu|ai|io|co|in|tech|app|news|info|me|biz|cc|de|fr|uk))\b/gi, '');
  title = title.replace(/\s+(Unite\.Ai|Fello AI|Tech-Insider\.org|Gasgoo|Oncodaily|BigGo Finance)$/gi, '');

  // Strip leading clickbait prefixes and leading/trailing dashes, colons, or dots
  title = title
    .replace(/^(?:exclusive\s*\/\s*|exclusive:\s*|breaking\s*:\s*|watch\s*:\s*|opinion\s*:\s*|update\s*:\s*)/i, '')
    .replace(/^[\s\-–—:.]+|[\s\-–—:.]+$/g, '')
    .trim();

  // Clean double spaces
  title = title.replace(/\s{2,}/g, ' ');

  return title;
}

export const cleanStoryTitle = cleanTitleOnly;

/**
 * Clean executive summary without repeated publisher phrases or trailing domains
 */
export function cleanSummaryText(text?: string | null): string {
  if (!text) return '';
  let summary = text
    .replace(/(?:Reported|Covered)\s+by\s+[^.\n]*?(?:on\s+[A-Za-z]+\s+\d+,\s+\d+)?\.?/gi, '')
    .replace(/\s*[—–-]\s*announced\s+via\s+[^.\n]*\.?/gi, '')
    .replace(/\b(?:according to|reported by|via)\s+(?:MarkTechPost|Semafor|TechCrunch|Reuters|Bloomberg|The Verge|VentureBeat|Wired|Ars Technica|CNBC|Forbes|Google News|AiThority|Inshorts|24\/7 Wall St\.?)\b,?\s*/gi, '')
    .replace(/Google\s+News\s*—\s*AI\s+tag-filtered\s*\([^)]*\)/gi, '')
    .replace(/AI\s+tag-filtered\s*\([^)]*\)/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s*\[\d{4}\]/g, '');

  // Strip trailing publisher after " - ", " – ", " — ", or " | "
  summary = summary.replace(/\s*[-–—|]\s*([A-Za-z0-9-]+\.[a-z]{2,}(?:\/\S*)?|[A-Za-z0-9\s&.',’()]+)$/i, (match, p1) => {
    const trimmed = p1.trim();
    if (
      /\.[a-z]{2,}/i.test(trimmed) ||
      trimmed.length <= 36 ||
      /news|times|post|herald|journal|tribune|wire|daily|insider|tech|bloomberg|reuters|verge|crunch|forbes|cnbc|wired|gizmodo|zdnet|ars|finance|global|unite|buzz|seeking alpha|stocktwits|aol|rappler|gasgoo|fello ai|oncodaily|invenglobal/i.test(trimmed)
    ) {
      return '';
    }
    return match;
  });

  // Strip trailing domain or publisher without hyphen
  summary = summary.replace(/\s+([a-zA-Z0-9-]+\.(?:com|org|net|hu|ai|io|co|in|tech|app|news|info|me|biz|cc|de|fr|uk))\b/gi, '');
  summary = summary.replace(/\s+(Unite\.Ai|Fello AI|Tech-Insider\.org|Gasgoo|Oncodaily|BigGo Finance)$/gi, '');

  summary = summary.replace(/^[\s\-–—:.]+|[\s\-–—:.]+$/g, '').trim();
  summary = summary.replace(/\s{2,}/g, ' ');

  return summary;
}

export function detectRealEntity(title: string, fallbackCompany?: string): string {
  return detectRealEntityEditorial(title, fallbackCompany);
}

export function isUnwantedJunkStory(title: string, summary?: string): boolean {
  const t = `${title || ''} ${summary || ''}`.toLowerCase();
  if (t.includes('hacking fears') || t.includes('limited cybersecurity data')) return true;
  if (t.includes('trained with limited cybersecurity') || t.includes('cybersecurity data amid hacking')) return true;
  return false;
}

export function cleanExecutiveText(text: string, title?: string): string {
  if (!text) return '';
  let cleaned = text
    .replace(/(?:Reported|Covered)\s+by\s+(?:Google\s+News|Reuters|TechCrunch|Bloomberg|AP|arXiv|Gasgoo|Rappler|Fello AI)[^.\n]*?(?:on\s+[A-Za-z]+\s+\d+,\s+\d+)?\.?/gi, '')
    .replace(/Google\s+News\s*—\s*AI\s+tag-filtered\s*\([^)]*\)/gi, '')
    .replace(/AI\s+tag-filtered\s*\([^)]*\)/gi, '')
    .replace(/Google\s+News\s*—\s*[A-Za-z0-9\s_-]+/gi, '')
    .replace(/\b(Rappler|Gasgoo|Fello AI|Stocktwits|Building Indiana Business|Tom's Hardware|Cybersecurity Insiders|Interesting Engineering)\b/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[2026\]/gi, '')
    .replace(/on\s+[A-Za-z]+\s+\d+,\s+\d+\.?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (title) {
    const cleanT = cleanTitleOnly(title).trim().toLowerCase();
    if (cleaned.toLowerCase().startsWith(cleanT)) {
      cleaned = cleaned.slice(cleanT.length).replace(/^[\s:–—.-]+/, '').trim();
    }
  }

  return cleaned;
}

/**
 * Picks the best real summary for a card while suppressing lines that merely
 * repeat or truncate the story headline.
 */
export function resolveCardSummary(story: {
  title: string;
  summary?: string | null;
  deck?: string | null;
  whyItMatters?: string | null;
  significance?: string | null;
}): string {
  const normalizeForCompare = (value: string) =>
    cleanTitleOnly(value)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normTitle = normalizeForCompare(story.title || '');
  const isDuplicateOfTitle = (text: string) => {
    const normText = normalizeForCompare(text);
    if (!normText || normText.length < 16) return true;
    if (!normTitle) return false;
    if (normText === normTitle || normTitle.startsWith(normText)) return true;
    if (normText.startsWith(normTitle) && normText.length <= normTitle.length + 30) return true;
    return false;
  };

  const primary = cleanSummaryText(story.deck || story.summary || '');
  const secondary = cleanSummaryText(story.whyItMatters || story.significance || '');

  if (primary && !isDuplicateOfTitle(primary)) {
    if (
      primary.length < 240 &&
      secondary &&
      !isDuplicateOfTitle(secondary) &&
      !normalizeForCompare(primary).includes(normalizeForCompare(secondary).slice(0, 40))
    ) {
      return `${primary} ${secondary}`;
    }
    return primary;
  }

  if (secondary && !isDuplicateOfTitle(secondary)) return secondary;

  // Fallback so cards with headline-only RSS rows never render blank.
  return generateFiveToEightLineOverviewEditorial(story as TimelineStoryDisplay);
}

export function getTopicSlug(topic?: string): string {
  if (!topic) return 'products';
  const t = topic.toLowerCase();
  if (t.includes('model')) return 'models';
  if (t.includes('product')) return 'products';
  if (t.includes('research') || t.includes('paper') || t.includes('science')) return 'research';
  if (t.includes('business') || t.includes('finance') || t.includes('funding')) return 'business';
  if (t.includes('policy') || t.includes('law') || t.includes('gov') || t.includes('regulat')) return 'policy';
  if (t.includes('dev') || t.includes('tool') || t.includes('infra') || t.includes('code')) return 'devtools';
  if (t.includes('benchmark')) return 'benchmarks';
  if (t.includes('open')) return 'opensource';
  return 'general';
}

export function getEntitySlug(entity?: string): string {
  if (!entity) return 'other';
  const e = entity.toLowerCase();
  if (e.includes('openai')) return 'openai';
  if (e.includes('google') || e.includes('deepmind')) return 'google';
  if (e.includes('anthropic') || e.includes('claude')) return 'anthropic';
  if (e.includes('meta') || e.includes('facebook') || e.includes('llama')) return 'meta';
  if (e.includes('microsoft') || e.includes('azure')) return 'microsoft';
  if (e.includes('nvidia')) return 'nvidia';
  if (e.includes('apple')) return 'apple';
  if (e.includes('xai') || e.includes('grok') || e.includes('musk')) return 'xai';
  if (e.includes('deepseek')) return 'deepseek';
  if (e.includes('mistral')) return 'mistral';
  if (e.includes('amazon') || e.includes('aws')) return 'amazon';
  if (e.includes('hugging')) return 'huggingface';
  if (e.includes('perplexity')) return 'perplexity';
  if (e.includes('alibaba') || e.includes('qwen')) return 'alibaba';
  if (e.includes('cohere')) return 'cohere';
  return 'other';
}

export function generateCleanOverview(s: TimelineStoryDisplay): string {
  return cleanSummaryText(s.deck || s.summary || '');
}

/**
 * Returns the story's cleaned real summary/deck for highlights.
 */
export function generateFiveToEightLineOverview(story: TimelineStoryDisplay): string {
  return cleanSummaryText(story.deck || story.summary || '');
}

/**
 * Notability scoring engine for the daily highlights
 */
export function scoreStoryNotability(s: TimelineStoryDisplay): number {
  let score = 5;
  const title = (s.title || '').toLowerCase();
  const company = (s.company || '').toLowerCase();

  // 1. Tier-1 Leading AI Lab bonus
  const tier1Labs = ['openai', 'google', 'deepmind', 'anthropic', 'meta', 'nvidia', 'microsoft', 'deepseek', 'mistral', 'apple'];
  if (tier1Labs.some((lab) => company.includes(lab) || title.includes(lab))) {
    score += 14;
  }

  // 2. High-impact milestone keywords
  const milestoneWords = [
    'unveil', 'release', 'launch', 'announce', 'breakthrough', 'zero-day',
    'vulnerability', 'valuation', 'funding', 'billion', 'trillion', 'carbon',
    'blackwell', 'supercluster', 'frontier', 'reasoning', 'kernel', 'exploit',
    'ipo', 'acquisition', 'partner',
  ];
  for (const word of milestoneWords) {
    if (title.includes(word)) score += 6;
  }

  // 3. Named model releases
  const modelNames = ['gpt', 'claude', 'gemini', 'llama', 'deepseek', 'qwen', 'kimi', 'mistral'];
  if (modelNames.some((m) => title.includes(m))) {
    score += 10;
  }

  // 4. Topic priority
  if (s.topic === 'Models') score += 10;
  else if (s.topic === 'Dev Tools & Infra') score += 6;
  else if (s.topic === 'Research') score += 4;

  // 5. Penalties for low-signal or routine fluff
  const minorWords = ['book', 'student', 'opinion', 'how to', 'tips', 'webinar', 'podcast', 'council', 'local', 'case study', 'protest'];
  for (const word of minorWords) {
    if (title.includes(word)) score -= 14;
  }

  if (s.upvoteCount && s.upvoteCount > 0) {
    score += Math.min(20, s.upvoteCount * 2);
  }

  return score;
}

export function ExploreTabs({
  stories = [],
  initialView = 'latest',
  initialMode = 'highlight',
}: {
  stories?: TimelineStoryDisplay[];
  initialView?: 'latest' | 'trending';
  initialMode?: 'highlight' | 'all' | 'foryou';
}) {
  const view = initialView;
  const { clientId, user, status: authStatus, openAuth } = useAuth();
  const isSignedIn = authStatus === 'signed-in' && Boolean(user);
  const localVoteSlugs = useVoteMirror(clientId);

  const [prevInitialMode, setPrevInitialMode] = useState<'highlight' | 'all' | 'foryou'>(initialMode);
  const [feedMode, setFeedMode] = useState<'highlight' | 'all' | 'foryou'>(initialMode);
  if (initialMode !== prevInitialMode) {
    setPrevInitialMode(initialMode);
    setFeedMode(initialMode);
  }
  const [prefsOpen, setPrefsOpen] = useState(true);
  const [prefsSavedNotice, setPrefsSavedNotice] = useState(false);
  const [keywordInput, setKeywordInput] = useState('');
  const [followingByUser, setFollowingByUser] = useState<
    Record<string, { labs: string[]; topics: string[]; keywords: string[]; matchMode: 'all' | 'any' }>
  >({});

  const activeUserId = isSignedIn && user?.id ? user.id : '';
  const currentFollowing = useMemo(() => {
    const empty: { labs: string[]; topics: string[]; keywords: string[]; matchMode: 'all' | 'any' } = {
      labs: [],
      topics: [],
      keywords: [],
      matchMode: 'all',
    };
    if (!activeUserId) return empty;
    if (followingByUser[activeUserId]) return followingByUser[activeUserId];

    const metaLabs = Array.isArray(user?.user_metadata?.followed_labs)
      ? (user.user_metadata.followed_labs as string[])
      : null;
    const metaTopics = Array.isArray(user?.user_metadata?.followed_topics)
      ? (user.user_metadata.followed_topics as string[])
      : null;
    const metaKeywords = Array.isArray(user?.user_metadata?.followed_keywords)
      ? (user.user_metadata.followed_keywords as string[])
      : null;
    const metaMatchMode: 'all' | 'any' = user?.user_metadata?.followed_match_mode === 'any' ? 'any' : 'all';
    if (metaLabs || metaTopics || metaKeywords) {
      return {
        labs: metaLabs ?? [],
        topics: metaTopics ?? [],
        keywords: metaKeywords ?? [],
        matchMode: metaMatchMode,
      };
    }

    if (typeof window === 'undefined') return empty;
    try {
      const raw = localStorage.getItem(`neubench_following_${activeUserId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          labs?: string[];
          topics?: string[];
          keywords?: string[];
          matchMode?: 'all' | 'any';
        };
        const storedMatchMode: 'all' | 'any' = parsed.matchMode === 'any' ? 'any' : 'all';
        return {
          labs: Array.isArray(parsed.labs) ? parsed.labs : [],
          topics: Array.isArray(parsed.topics) ? parsed.topics : [],
          keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
          matchMode: storedMatchMode,
        };
      }
    } catch {
      // Ignore storage errors
    }
    return empty;
  }, [activeUserId, followingByUser, user]);

  const followedLabs = currentFollowing.labs;
  const followedTopics = currentFollowing.topics;
  const followedKeywords = currentFollowing.keywords;
  const forYouMatchMode = currentFollowing.matchMode;
  const hasFollowingPrefs =
    followedLabs.length > 0 || followedTopics.length > 0 || followedKeywords.length > 0;
  const activePrefGroupCount =
    (followedLabs.length > 0 ? 1 : 0) +
    (followedTopics.length > 0 ? 1 : 0) +
    (followedKeywords.length > 0 ? 1 : 0);

  const persistFollowing = (
    nextLabs: string[],
    nextTopics: string[],
    nextKeywords: string[] = followedKeywords,
    nextMatchMode: 'all' | 'any' = forYouMatchMode,
  ) => {
    if (!activeUserId) return;
    const payload = {
      labs: nextLabs,
      topics: nextTopics,
      keywords: nextKeywords,
      matchMode: nextMatchMode,
    };
    setFollowingByUser((prev) => ({
      ...prev,
      [activeUserId]: payload,
    }));
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`neubench_following_${activeUserId}`, JSON.stringify(payload));
      } catch {
        // Ignore storage errors
      }
    }
  };

  const syncFollowingToAccount = async (
    labs: string[],
    topics: string[],
    keywords: string[],
    matchMode: 'all' | 'any',
  ) => {
    const supabase = createClient();
    if (supabase && isSignedIn) {
      await supabase.auth.updateUser({
        data: {
          followed_labs: labs,
          followed_topics: topics,
          followed_keywords: keywords,
          followed_match_mode: matchMode,
        },
      }).catch(() => undefined);
    }
  };

  const savePreferencesToAccount = async () => {
    persistFollowing(followedLabs, followedTopics, followedKeywords, forYouMatchMode);
    setPrefsOpen(false);
    setPrefsSavedNotice(true);
    setTimeout(() => setPrefsSavedNotice(false), 2500);
    await syncFollowingToAccount(followedLabs, followedTopics, followedKeywords, forYouMatchMode);
  };

  const toggleFollowLab = (lab: string) => {
    const next = followedLabs.includes(lab)
      ? followedLabs.filter((item) => item !== lab)
      : [...followedLabs, lab];
    persistFollowing(next, followedTopics, followedKeywords, forYouMatchMode);
  };

  const toggleFollowTopic = (topic: string) => {
    const next = followedTopics.includes(topic)
      ? followedTopics.filter((item) => item !== topic)
      : [...followedTopics, topic];
    persistFollowing(followedLabs, next, followedKeywords, forYouMatchMode);
  };

  const addFollowKeyword = () => {
    const clean = keywordInput.trim().slice(0, 32);
    if (!clean) return;
    if (followedKeywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
      setKeywordInput('');
      return;
    }
    const next = [...followedKeywords, clean].slice(0, 8);
    persistFollowing(followedLabs, followedTopics, next, forYouMatchMode);
    setKeywordInput('');
  };

  const removeFollowKeyword = (kw: string) => {
    const next = followedKeywords.filter((item) => item !== kw);
    persistFollowing(followedLabs, followedTopics, next, forYouMatchMode);
  };

  const setForYouMatchMode = (nextMode: 'all' | 'any') => {
    persistFollowing(followedLabs, followedTopics, followedKeywords, nextMode);
    void syncFollowingToAccount(followedLabs, followedTopics, followedKeywords, nextMode);
  };

  const clearForYouPreferences = () => {
    persistFollowing([], [], [], 'all');
    setKeywordInput('');
    void syncFollowingToAccount([], [], [], 'all');
  };

  const matchesForYou = useMemo(() => {
    return (s: TimelineStoryDisplay) => {
      if (!hasFollowingPrefs) return true;
      const checks: boolean[] = [];
      if (followedLabs.length > 0) {
        checks.push(
          followedLabs.some((lab) => {
            const l = lab.toLowerCase();
            return (
              (s.company && s.company.toLowerCase().includes(l)) ||
              s.title.toLowerCase().includes(l)
            );
          }),
        );
      }
      if (followedTopics.length > 0) {
        checks.push(followedTopics.some((t) => s.topic?.toLowerCase() === t.toLowerCase()));
      }
      if (followedKeywords.length > 0) {
        const haystack = `${s.title} ${s.summary || ''} ${s.company || ''}`.toLowerCase();
        checks.push(followedKeywords.some((kw) => haystack.includes(kw.toLowerCase())));
      }
      if (checks.length === 0) return true;
      return forYouMatchMode === 'any' ? checks.some(Boolean) : checks.every(Boolean);
    };
  }, [hasFollowingPrefs, followedLabs, followedTopics, followedKeywords, forYouMatchMode]);

  // Find current calendar date in the visitor's local timezone.
  const now = new Date();
  const calYear = String(now.getFullYear());
  const calMonth = MONTHS[now.getMonth()]?.name || 'Nov';
  const calDay = String(now.getDate());

  // Default to the current calendar date instead of the newest published story.
  const defaultYear = calYear;
  const defaultMonth = calMonth;
  const defaultDay = calDay;

  const [selectedYear, setSelectedYear] = useState<string>(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);
  const [selectedDay, setSelectedDay] = useState<string>(defaultDay);

  // Highlights cache: holds top 5 highlights + total count for that date
  const [dateHighlightsCache, setDateHighlightsCache] = useState<
    Record<string, { stories: TimelineStoryDisplay[]; total: number }>
  >(() => {
    const map: Record<string, { stories: TimelineStoryDisplay[]; total: number }> = {};
    const defaultMIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === defaultMonth.toLowerCase());
    const todayKey = `${defaultYear}-${String(defaultMIdx >= 0 ? defaultMIdx + 1 : 11).padStart(2, '0')}-${String(defaultDay).padStart(2, '0')}`;
    const todayStories = stories.filter((s) => {
      return (
        String(s.year) === defaultYear &&
        s.month.toLowerCase() === defaultMonth.toLowerCase() &&
        String(s.day).replace(/^0/, '') === String(defaultDay).replace(/^0/, '')
      );
    });
    if (todayStories.length > 0) {
      const deduped = deduplicateStories(todayStories);
      const ranked = selectDigestHighlights(deduped, 5);
      map[todayKey] = {
        stories: ranked.length > 0 ? ranked : deduped.slice(0, 5),
        total: todayStories.length,
      };
    }
    return map;
  });

  // All Feed cache: holds full chronological dispatches for that date (only populated on-demand!)
  const [dateAllCache, setDateAllCache] = useState<Record<string, TimelineStoryDisplay[]>>(() => {
    const map: Record<string, TimelineStoryDisplay[]> = {};
    const defaultMIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === defaultMonth.toLowerCase());
    const todayKey = `${defaultYear}-${String(defaultMIdx >= 0 ? defaultMIdx + 1 : 11).padStart(2, '0')}-${String(defaultDay).padStart(2, '0')}`;
    const todayStories = stories.filter((s) => {
      return (
        String(s.year) === defaultYear &&
        s.month.toLowerCase() === defaultMonth.toLowerCase() &&
        String(s.day).replace(/^0/, '') === String(defaultDay).replace(/^0/, '')
      );
    });
    if (todayStories.length > 0) map[todayKey] = todayStories;
    return map;
  });

  const [loadingFetchKey, setLoadingFetchKey] = useState<string | null>(null);
  const attemptedFetchRef = useRef<Set<string>>(new Set());
  const pendingFetchRef = useRef<Set<string>>(new Set());
  const activeFetchKeyRef = useRef<string | null>(null);
  const [trendingFeedStories, setTrendingFeedStories] = useState(stories);
  const [trendingFetchStatus, setTrendingFetchStatus] = useState<'loading' | 'ready' | 'error'>(
    view === 'trending' && stories.length === 0 ? 'loading' : 'ready',
  );
  const [trendingRetryCount, setTrendingRetryCount] = useState(0);

  // Continuous multi-day stream for All Feed & For You tabs
  const [streamStories, setStreamStories] = useState<TimelineStoryDisplay[]>(stories);
  const [streamHasMore, setStreamHasMore] = useState<boolean>(stories.length >= 40);
  const [isLoadingStream, setIsLoadingStream] = useState<boolean>(false);

  // Progressive batch loading for All Feed / For You (Loads 15 items initially, +15 on scroll)
  const [visibleAllFeedCount, setVisibleAllFeedCount] = useState<number>(15);
  const [isLoadingMoreBatches, setIsLoadingMoreBatches] = useState<boolean>(false);
  const infiniteScrollSentinelRef = useRef<HTMLDivElement | null>(null);

  const [selectedTopic, setSelectedTopic] = useState<string>('all');
  const [selectedCompany, setSelectedCompany] = useState<string>('all');
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('all');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [openDropdown, setOpenDropdown] = useState<'day' | 'month' | 'year' | null>(null);
  const closeTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Mobile and desktop search UIs are rendered side by side (one hidden by CSS),
  // so each needs its own wrapper/input ref. A single shared ref pointed at the
  // hidden desktop wrapper, which made the click-outside handler close the
  // search as soon as you clicked inside the visible mobile one.
  const mobileSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const desktopSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const resetFeedBatch = <T,>(setValue: (value: T) => void, value: T) => {
    setValue(value);
    setVisibleAllFeedCount(10);
  };

  useEffect(() => {
    if (view !== 'trending' || stories.length > 0) return;

    const controller = new AbortController();

    const loadTrendingStories = async () => {
      try {
        const response = await fetch('/api/stories?limit=200', { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Trending stories request failed with status ${response.status}`);
        }

        const payload: unknown = await response.json();
        if (
          typeof payload !== 'object' ||
          payload === null ||
          !('stories' in payload) ||
          !Array.isArray(payload.stories)
        ) {
          throw new Error('Trending stories response did not contain a stories list');
        }

        const validStories = payload.stories.filter(isTimelineStoryDisplay);
        if (validStories.length !== payload.stories.length) {
          throw new Error('Trending stories response contained invalid story records');
        }

        setTrendingFeedStories(validStories);
        setTrendingFetchStatus('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to load trending stories:', error);
        setTrendingFetchStatus('error');
      }
    };

    void loadTrendingStories();
    return () => controller.abort();
  }, [view, stories, trendingRetryCount]);

  // Close search when clicking outside if query is empty
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const insideMobile = mobileSearchWrapRef.current?.contains(target) ?? false;
      const insideDesktop = desktopSearchWrapRef.current?.contains(target) ?? false;
      if (isSearchOpen && !insideMobile && !insideDesktop && !searchQuery.trim()) {
        setIsSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSearchOpen, searchQuery]);

  // Focus whichever search input is actually visible at the current width.
  const focusSearchInput = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 1080) {
      mobileSearchInputRef.current?.focus();
    } else {
      searchInputRef.current?.focus();
    }
  };

  // Global keyboard shortcut for search (Cmd+K / Ctrl+K)
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => {
          const next = !prev;
          if (next) setTimeout(focusSearchInput, 60);
          return next;
        });
      } else if (e.key === 'Escape' && isSearchOpen) {
        resetFeedBatch(setSearchQuery, '');
        setIsSearchOpen(false);
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isSearchOpen]);

  const handleMouseEnter = (type: 'day' | 'month' | 'year') => {
    // Mobile / tablet: the date pickers are static — selection happens via the
    // left/right day buttons (and the Today jump) instead of hover.
    if (typeof window !== 'undefined' && window.innerWidth <= 1080) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpenDropdown(type);
  };

  const handleMouseLeave = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 1080) return;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setOpenDropdown(null);
    }, 280);
  };

  // Mobile / tablet: date pickers are static and only steppable via the
  // left/right day buttons (+ Today jump). No hover / tap-open affordance.
  const canOpenPickers = () => typeof window !== 'undefined' && window.innerWidth > 1080;
  const handlePickerTriggerClick = (type: 'day' | 'month' | 'year') => {
    if (!canOpenPickers()) return;
    setOpenDropdown((prev) => (prev === type ? null : type));
  };

  const daysInMonth = useMemo(() => {
    const monthIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === selectedMonth.toLowerCase());
    const yearNum = parseInt(selectedYear, 10) || 2026;
    if (monthIdx === -1) return 31;
    return new Date(yearNum, monthIdx + 1, 0).getDate();
  }, [selectedMonth, selectedYear]);

  // Compute canonical date key: YYYY-MM-DD
  const selectedMonthIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === selectedMonth.toLowerCase());
  const selectedMonthNum = String(selectedMonthIdx >= 0 ? selectedMonthIdx + 1 : 11).padStart(2, '0');
  const selectedDayNum = String(selectedDay).padStart(2, '0');
  const selectedDateKey = `${selectedYear}-${selectedMonthNum}-${selectedDayNum}`;
  const isLoadingHighlights =
    feedMode === 'highlight' && loadingFetchKey === `hl:${selectedDateKey}`;

  // Automatically lazy-load dispatches when moving to any date
  // In Highlight Mode: loads ONLY the top 5 highlights and total count (fast, lightweight!)
  // In All Feed Mode: loads full chronological stream on-demand
  // Dedicated, non-blocking asynchronous data loader with deduplicated in-flight guards
  useEffect(() => {
    if (view !== 'latest') return;

    const attemptedFetches = attemptedFetchRef.current;

    if (feedMode === 'all') {
      if (dateAllCache[selectedDateKey] !== undefined) {
        return;
      }
      const fetchKey = `all:${selectedDateKey}`;
      if (attemptedFetches.has(fetchKey)) {
        if (pendingFetchRef.current.has(fetchKey)) {
          activeFetchKeyRef.current = fetchKey;
          setLoadingFetchKey(fetchKey);
          return () => {
            if (activeFetchKeyRef.current === fetchKey) activeFetchKeyRef.current = null;
          };
        }
        return;
      }
      attemptedFetches.add(fetchKey);
      pendingFetchRef.current.add(fetchKey);
      activeFetchKeyRef.current = fetchKey;
      setLoadingFetchKey(fetchKey);
      const finishLoading = () => {
        if (activeFetchKeyRef.current === fetchKey) {
          activeFetchKeyRef.current = null;
        }
        setLoadingFetchKey((current) => (current === fetchKey ? null : current));
      };

      fetch(`/api/stories?date=${selectedDateKey}&mode=all`)
        .then((res) => {
          if (!res.ok) throw new Error('Failed to fetch all stories');
          return res.json();
        })
        .then(async (data) => {
          let fetched: TimelineStoryDisplay[] = Array.isArray(data?.stories) ? data.stories : [];
          if (fetched.length === 0) {
            // Direct client fallback
            const direct = await fetchDirectFromSupabase(selectedDateKey, 100);
            if (direct.length > 0) fetched = direct;
          }
          finishLoading();
          setDateAllCache((prev) => ({
            ...prev,
            [selectedDateKey]: fetched,
          }));
        })
        .catch(async (err) => {
          console.warn('API stories fetch failed, falling back to direct Supabase:', err);
          const direct = await fetchDirectFromSupabase(selectedDateKey, 100);
          finishLoading();
          setDateAllCache((prev) => ({
            ...prev,
            [selectedDateKey]: direct,
          }));
        })
        .finally(() => {
          pendingFetchRef.current.delete(fetchKey);
          finishLoading();
        });

      return () => {
        if (activeFetchKeyRef.current === fetchKey) activeFetchKeyRef.current = null;
      };
    } else {
      // feedMode === 'highlight' -> Fast Path: only fetch highlights + total count!
      if (dateHighlightsCache[selectedDateKey] !== undefined) {
        return;
      }
      const fetchKey = `hl:${selectedDateKey}`;
      if (attemptedFetches.has(fetchKey)) {
        if (pendingFetchRef.current.has(fetchKey)) {
          activeFetchKeyRef.current = fetchKey;
          setLoadingFetchKey(fetchKey);
          return () => {
            if (activeFetchKeyRef.current === fetchKey) activeFetchKeyRef.current = null;
          };
        }
        return;
      }
      attemptedFetches.add(fetchKey);
      pendingFetchRef.current.add(fetchKey);
      activeFetchKeyRef.current = fetchKey;
      setLoadingFetchKey(fetchKey);
      const finishLoading = () => {
        if (activeFetchKeyRef.current === fetchKey) {
          activeFetchKeyRef.current = null;
        }
        setLoadingFetchKey((current) => (current === fetchKey ? null : current));
      };

      fetch(`/api/stories?date=${selectedDateKey}&mode=highlights`)
        .then((res) => {
          if (!res.ok) throw new Error('Failed to fetch highlights');
          return res.json();
        })
        .then(async (data) => {
          let fetched: TimelineStoryDisplay[] = Array.isArray(data?.stories) ? data.stories : [];
          let total = typeof data?.total === 'number' ? data.total : fetched.length;
          if (fetched.length === 0) {
            // Direct client fallback to ensure user never sees empty screen
            const direct = await fetchDirectFromSupabase(selectedDateKey, 20);
            if (direct.length > 0) {
              const deduped = deduplicateStories(direct);
              const ranked = selectDigestHighlights(deduped, 5);
              fetched = ranked.length > 0 ? ranked : deduped.slice(0, 5);
              total = direct.length;
            } else {
              total = 0;
            }
          }
          finishLoading();
          setDateHighlightsCache((prev) => ({
            ...prev,
            [selectedDateKey]: { stories: fetched, total },
          }));
        })
        .catch(async (err) => {
          console.warn('API highlights fetch failed, using resilient direct Supabase fallback:', err);
          const direct = await fetchDirectFromSupabase(selectedDateKey, 20);
          finishLoading();
          if (direct.length > 0) {
            const deduped = deduplicateStories(direct);
            const ranked = selectDigestHighlights(deduped, 5);
            setDateHighlightsCache((prev) => ({
              ...prev,
              [selectedDateKey]: { stories: ranked.length > 0 ? ranked : deduped.slice(0, 5), total: direct.length },
            }));
          } else {
            setDateHighlightsCache((prev) => ({
              ...prev,
              [selectedDateKey]: { stories: [], total: 0 },
            }));
          }
        })
        .finally(() => {
          pendingFetchRef.current.delete(fetchKey);
          finishLoading();
        });

      return () => {
        if (activeFetchKeyRef.current === fetchKey) activeFetchKeyRef.current = null;
      };
    }
  }, [view, selectedDateKey, feedMode, dateHighlightsCache, dateAllCache]);

  // Exact total available feed dispatches for the active date
  const totalFeedCount = useMemo(() => {
    if (dateAllCache[selectedDateKey] && dateAllCache[selectedDateKey].length > 0) {
      return dateAllCache[selectedDateKey].length;
    }
    if (dateHighlightsCache[selectedDateKey]) {
      return dateHighlightsCache[selectedDateKey].total;
    }
    const ssrMatches = stories.filter((s) => {
      const matchYear = String(s.year) === selectedYear;
      const matchMonth = s.month.toLowerCase() === selectedMonth.toLowerCase();
      const matchDay = String(s.day).replace(/^0/, '') === String(selectedDay).replace(/^0/, '');
      return matchYear && matchMonth && matchDay;
    });
    return ssrMatches.length;
  }, [dateAllCache, dateHighlightsCache, selectedDateKey, stories, selectedYear, selectedMonth, selectedDay]);

  const daysWithStories = useMemo(() => {
    const set = new Set<string>();
    for (const s of stories) {
      if (String(s.year) === selectedYear && s.month.toLowerCase() === selectedMonth.toLowerCase()) {
        set.add(String(s.day).replace(/^0/, ''));
      }
    }
    for (const key of Object.keys(dateHighlightsCache)) {
      const [y, m, d] = key.split('-');
      const mIdx = parseInt(m, 10) - 1;
      const mName = MONTHS[mIdx]?.name || '';
      if (y === selectedYear && mName.toLowerCase() === selectedMonth.toLowerCase()) {
        if (dateHighlightsCache[key].total > 0) {
          set.add(String(parseInt(d, 10)));
        }
      }
    }
    for (const key of Object.keys(dateAllCache)) {
      const [y, m, d] = key.split('-');
      const mIdx = parseInt(m, 10) - 1;
      const mName = MONTHS[mIdx]?.name || '';
      if (y === selectedYear && mName.toLowerCase() === selectedMonth.toLowerCase()) {
        if (dateAllCache[key].length > 0) {
          set.add(String(parseInt(d, 10)));
        }
      }
    }
    return set;
  }, [stories, dateHighlightsCache, dateAllCache, selectedYear, selectedMonth]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const s of stories) {
      if (s.year) set.add(String(s.year));
    }
    set.add('2026');
    set.add('2025');
    set.add('2024');
    set.add('2023');
    return Array.from(set).sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
  }, [stories]);

  const dateFilterOptions = useMemo<FilterOption[]>(() => {
    const opts: FilterOption[] = [
      { value: 'all', label: 'All Dates' },
      { value: 'today', label: 'Today' },
      { value: '7d', label: 'Last 7 Days' },
      { value: '30d', label: 'Last 30 Days' },
    ];
    const monthKeys = new Set<string>();
    const yearKeys = new Set<string>();
    for (const s of streamStories) {
      if (s.date && /^\d{4}-\d{2}/.test(s.date)) {
        monthKeys.add(s.date.slice(0, 7));
        yearKeys.add(s.date.slice(0, 4));
      } else if (s.year) {
        yearKeys.add(String(s.year));
      }
    }
    const sortedMonths = Array.from(monthKeys).sort((a, b) => b.localeCompare(a)).slice(0, 12);
    for (const ym of sortedMonths) {
      const [y, m] = ym.split('-');
      const mName = MONTHS[parseInt(m, 10) - 1]?.name || m;
      opts.push({ value: `m:${ym}`, label: `${mName} ${y}` });
    }
    const sortedYears = Array.from(yearKeys).sort((a, b) => b.localeCompare(a));
    for (const y of sortedYears) {
      opts.push({ value: `y:${y}`, label: `Year ${y}` });
    }
    return opts;
  }, [streamStories]);

  const isToday =
    selectedYear === defaultYear &&
    selectedMonth === defaultMonth &&
    String(selectedDay) === String(defaultDay);
  const hasActiveFilters =
    selectedTopic !== 'all' ||
    selectedCompany !== 'all' ||
    (feedMode !== 'highlight' && selectedDateFilter !== 'all') ||
    searchQuery.trim().length > 0;

  // Filter and rank stories for the current selected date
  const { allDayStories, highlightStories, displayedStories } = useMemo(() => {
    const applyFilters = (items: TimelineStoryDisplay[]) => {
      let filtered = items;
      if (selectedTopic !== 'all') {
        filtered = filtered.filter((s) => s.topic?.toLowerCase() === selectedTopic.toLowerCase());
      }
      if (selectedCompany !== 'all') {
        filtered = filtered.filter((s) => s.company?.toLowerCase() === selectedCompany.toLowerCase());
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        filtered = filtered.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (s.summary && s.summary.toLowerCase().includes(q)) ||
            (s.company && s.company.toLowerCase().includes(q)),
        );
      }
      return filtered;
    };

    // 1. All Feed / For You: continuous multi-day stream across all dates
    if (feedMode === 'all' || feedMode === 'foryou') {
      let continuous = applyFilters(streamStories);
      if (selectedDateFilter !== 'all') {
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const todayIso = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
        if (selectedDateFilter === 'today') {
          continuous = continuous.filter((s) => s.date === todayIso);
        } else if (selectedDateFilter === '7d') {
          const d7 = new Date(now.getTime() - 7 * 86400_000);
          const d7Iso = `${d7.getUTCFullYear()}-${pad(d7.getUTCMonth() + 1)}-${pad(d7.getUTCDate())}`;
          continuous = continuous.filter((s) => s.date >= d7Iso);
        } else if (selectedDateFilter === '30d') {
          const d30 = new Date(now.getTime() - 30 * 86400_000);
          const d30Iso = `${d30.getUTCFullYear()}-${pad(d30.getUTCMonth() + 1)}-${pad(d30.getUTCDate())}`;
          continuous = continuous.filter((s) => s.date >= d30Iso);
        } else if (selectedDateFilter.startsWith('m:')) {
          const ym = selectedDateFilter.slice(2);
          continuous = continuous.filter((s) => s.date?.startsWith(ym));
        } else if (selectedDateFilter.startsWith('y:')) {
          const yr = selectedDateFilter.slice(2);
          continuous = continuous.filter((s) => String(s.year) === yr || s.date?.startsWith(yr));
        }
      }
      if (feedMode === 'foryou') {
        continuous = continuous.filter(matchesForYou);
      }
      const dedupedStream = continuous.length > 0 ? deduplicateStories(continuous) : [];
      dedupedStream.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return {
        allDayStories: dedupedStream,
        highlightStories: [],
        displayedStories: dedupedStream,
      };
    }

    // 2. Highlight mode: day-by-day Top 5 for selectedDateKey
    let rawList: TimelineStoryDisplay[] = [];
    if (dateAllCache[selectedDateKey]) {
      rawList = dateAllCache[selectedDateKey];
    } else {
      const matchSsr = stories.filter((s) => {
        const matchYear = String(s.year) === selectedYear;
        const matchMonth = s.month.toLowerCase() === selectedMonth.toLowerCase();
        const matchDay = String(s.day).replace(/^0/, '') === String(selectedDay).replace(/^0/, '');
        return matchYear && matchMonth && matchDay;
      });
      if (matchSsr.length > 0) {
        rawList = matchSsr;
      }
    }

    const dayList = rawList.length > 0 ? applyFilters(rawList) : [];
    const dedupedDayStories = dayList.length > 0 ? deduplicateStories(dayList) : [];

    // Highlight stories (prioritize dateHighlightsCache if available)
    let highlights: TimelineStoryDisplay[] = [];
    if (dateHighlightsCache[selectedDateKey]?.stories?.length > 0) {
      const hlList = applyFilters(dateHighlightsCache[selectedDateKey].stories);
      highlights = hlList.slice(0, 5);
    } else if (dedupedDayStories.length > 0) {
      const digestRanked = selectDigestHighlights(dedupedDayStories, 5);
      highlights = digestRanked.length > 0 ? digestRanked : dedupedDayStories.slice(0, 5);
    }

    return {
      allDayStories: dedupedDayStories,
      highlightStories: highlights,
      displayedStories: highlights,
    };
  }, [dateAllCache, dateHighlightsCache, selectedDateKey, stories, streamStories, selectedYear, selectedMonth, selectedDay, selectedTopic, selectedCompany, selectedDateFilter, searchQuery, feedMode, matchesForYou]);

  const loadMoreStream = useCallback(async () => {
    if (isLoadingStream || !streamHasMore) return;
    setIsLoadingStream(true);
    try {
      const res = await fetch(`/api/stories?offset=${streamStories.length}&limit=40`);
      if (!res.ok) return;
      const data = (await res.json()) as { stories?: TimelineStoryDisplay[]; hasMore?: boolean };
      if (Array.isArray(data.stories) && data.stories.length > 0) {
        setStreamStories((prev) => {
          const seen = new Set(prev.map((s) => s.slug || s.id));
          const next = [...prev];
          for (const item of data.stories ?? []) {
            const k = item.slug || item.id;
            if (!seen.has(k)) {
              seen.add(k);
              next.push(item);
            }
          }
          next.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          return next;
        });
      }
      setStreamHasMore(Boolean(data.hasMore));
    } catch {
      // Ignore transient network errors on scroll
    } finally {
      setIsLoadingStream(false);
    }
  }, [isLoadingStream, streamHasMore, streamStories.length]);

  // Infinite scroll IntersectionObserver: loads +15 items and fetches older dates when near end
  useEffect(() => {
    if (feedMode !== 'all' && feedMode !== 'foryou') return;
    const sentinel = infiniteScrollSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && entry.isIntersecting) {
          setVisibleAllFeedCount((prev) => {
            if (prev < allDayStories.length) {
              setIsLoadingMoreBatches(true);
              setTimeout(() => setIsLoadingMoreBatches(false), 200);
              return Math.min(prev + 15, allDayStories.length);
            }
            return prev;
          });
          if (visibleAllFeedCount + 15 >= allDayStories.length && streamHasMore) {
            void loadMoreStream();
          }
        }
      },
      { rootMargin: '250px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [feedMode, allDayStories.length, visibleAllFeedCount, streamHasMore, loadMoreStream]);

  const fiveSecondPoints = useMemo(() => {
    return generateFiveSecondDayPoints(highlightStories);
  }, [highlightStories]);

  // Steppers that cleanly cross month and year boundaries
  const handlePrevDay = () => {
    const curDay = parseInt(selectedDay, 10);
    if (curDay > 1) {
      resetFeedBatch(setSelectedDay, String(curDay - 1));
      return;
    }
    // Cross to previous month
    const mIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === selectedMonth.toLowerCase());
    if (mIdx > 0) {
      const prevMonth = MONTHS[mIdx - 1];
      const prevYearNum = parseInt(selectedYear, 10) || 2026;
      const lastDayOfPrevMonth = new Date(prevYearNum, mIdx, 0).getDate();
      resetFeedBatch(setSelectedMonth, prevMonth.name);
      resetFeedBatch(setSelectedDay, String(lastDayOfPrevMonth));
    } else {
      // Cross to previous year (December 31)
      const yNum = parseInt(selectedYear, 10) || 2026;
      resetFeedBatch(setSelectedYear, String(yNum - 1));
      resetFeedBatch(setSelectedMonth, 'Dec');
      resetFeedBatch(setSelectedDay, '31');
    }
  };

  const handleNextDay = () => {
    const curDay = parseInt(selectedDay, 10);
    if (curDay < daysInMonth) {
      resetFeedBatch(setSelectedDay, String(curDay + 1));
      return;
    }
    // Cross to next month
    const mIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === selectedMonth.toLowerCase());
    if (mIdx < MONTHS.length - 1) {
      const nextMonth = MONTHS[mIdx + 1];
      resetFeedBatch(setSelectedMonth, nextMonth.name);
      resetFeedBatch(setSelectedDay, '1');
    } else {
      // Cross to next year (January 1)
      const yNum = parseInt(selectedYear, 10) || 2026;
      resetFeedBatch(setSelectedYear, String(yNum + 1));
      resetFeedBatch(setSelectedMonth, 'Jan');
      resetFeedBatch(setSelectedDay, '1');
    }
  };

  const handleGoToToday = () => {
    const defaultMonthIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === defaultMonth.toLowerCase());
    const todayKey = `${defaultYear}-${String(defaultMonthIdx >= 0 ? defaultMonthIdx + 1 : 11).padStart(2, '0')}-${String(defaultDay).padStart(2, '0')}`;
    attemptedFetchRef.current.delete(`hl:${todayKey}`);
    setDateHighlightsCache((prev) => {
      const next = { ...prev };
      delete next[todayKey];
      return next;
    });
    resetFeedBatch(setSelectedYear, defaultYear);
    resetFeedBatch(setSelectedMonth, defaultMonth);
    resetFeedBatch(setSelectedDay, defaultDay);
  };

  // Monthly bounds calculation (current calendar month)
  const monthBounds = useMemo(() => {
    const mIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === defaultMonth.toLowerCase());
    const monthNum = mIdx >= 0 ? mIdx : 11;
    const yNum = parseInt(defaultYear, 10) || 2026;
    const startDate = new Date(yNum, monthNum, 1, 0, 0, 0, 0);
    const endDate = new Date(yNum, monthNum + 1, 1, 0, 0, 0, 0);
    return { startDate, endDate };
  }, [defaultYear, defaultMonth]);

  const monthRangeStr = useMemo(() => {
    const fullMonth =
      MONTHS[monthBounds.startDate.getMonth()]?.fullName || defaultMonth;
    return `${fullMonth} ${monthBounds.startDate.getFullYear()}`;
  }, [monthBounds, defaultMonth]);

  // Trending items computed ONLY when view === 'trending'
  const trendingStories = useMemo(() => {
    if (view !== 'trending') return [];

    const startTime = monthBounds.startDate.getTime();
    const endTime = monthBounds.endDate.getTime();

    // Include all stories from this month (upvotes + multi-outlet buzz)
    let list = trendingFeedStories.filter((s) => {
      let storyTime: number;
      if (s.date && s.date.includes('-')) {
        const [y, m, d] = s.date.split('-').map(Number);
        storyTime = new Date(y, m - 1, d, 12, 0, 0).getTime();
      } else {
        const mIdx = MONTHS.findIndex((m) => m.name.toLowerCase() === (s.month || '').toLowerCase());
        const dNum = parseInt(s.day, 10) || 1;
        const yNum = parseInt(s.year, 10) || 2026;
        storyTime = new Date(yNum, mIdx >= 0 ? mIdx : 10, dNum, 12, 0, 0).getTime();
      }
      return storyTime >= startTime && storyTime < endTime;
    });

    // If this month has no stories yet (e.g. local dev seed data or start of month),
    // fall back to the most recent available stories so Trending is never blank.
    if (list.length === 0 && trendingFeedStories.length > 0) {
      list = trendingFeedStories;
    }

    // Deduplicate and compute multi-outlet coverage buzz
    list = deduplicateStories(list);

    if (selectedCompany !== 'all') {
      list = list.filter((s) => s.company?.toLowerCase() === selectedCompany.toLowerCase());
    }

    if (selectedTopic !== 'all') {
      list = list.filter((s) => s.topic?.toLowerCase() === selectedTopic.toLowerCase());
    }

    if (searchQuery.trim().length > 0) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          (s.summary && s.summary.toLowerCase().includes(q)) ||
          (s.company && s.company.toLowerCase().includes(q))
      );
    }

    return list
      .slice()
      .sort((a, b) => {
        const aVotes = (a.upvoteCount ?? 0) + (localVoteSlugs.has(a.slug) ? 1 : 0);
        const bVotes = (b.upvoteCount ?? 0) + (localVoteSlugs.has(b.slug) ? 1 : 0);
        const aScore = aVotes * 25 + scoreDigestStory(a);
        const bScore = bVotes * 25 + scoreDigestStory(b);
        const diff = bScore - aScore;
        if (diff !== 0) return diff;
        return (b.date || '').localeCompare(a.date || '');
      })
      .slice(0, 15);
  }, [view, trendingFeedStories, monthBounds, localVoteSlugs, selectedCompany, selectedTopic, searchQuery]);

  const activeFilterCount =
    Number(selectedCompany !== 'all') +
    Number(selectedTopic !== 'all') +
    Number(view === 'latest' && feedMode !== 'highlight' && selectedDateFilter !== 'all');

  return (
    <div className="ex-root">
      {/* Pinned Sticky Header */}
      <div className="ex-header-sticky">
        <header className="ex-top topbar archive-topbar">
          <div className="ex-top-brand-row">
            <Link href="/latest" className="ex-brand wordmark" aria-label="NEUBENCH, AI news" title="NEUBENCH AI news">
              <span className="neubench-logo-e" aria-hidden="true" style={{ width: 26, height: 30, display: 'inline-flex' }}>
                <svg viewBox="0 0 65 72" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
              <rect className="neubench-logo-bar neubench-logo-bar--blue" x="0" y="0" width="65" height="16" rx="8" fill="#22E6FF" />
              <rect className="neubench-logo-bar neubench-logo-bar--yellow" x="0" y="28" width="65" height="16" rx="8" fill="#F5D300" />
              <rect className="neubench-logo-bar neubench-logo-bar--teal" x="0" y="56" width="65" height="16" rx="8" fill="#FF6A1A" />
                </svg>
              </span>
            </Link>

            <div className="ex-mobile-top-actions">
              <button
                type="button"
                className={`ex-mobile-search-toggle ${isSearchOpen ? 'is-active' : ''}`}
                onClick={() => {
                  setIsSearchOpen(!isSearchOpen);
                  if (!isSearchOpen) {
                    setTimeout(focusSearchInput, 50);
                  }
                }}
                aria-label="Toggle search"
              >
                <Search size={15} />
              </button>
              <AccountButton iconOnly />
            </div>
          </div>

          {isSearchOpen && (
            <div className="ex-mobile-header-search-bar" ref={mobileSearchWrapRef}>
              <Search size={14} className="ex-search-icon" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                autoFocus
                placeholder="Search dispatches, companies..."
                value={searchQuery}
                onChange={(e) => resetFeedBatch(setSearchQuery, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    resetFeedBatch(setSearchQuery, '');
                    setIsSearchOpen(false);
                  }
                }}
                className="ex-mobile-search-input"
                aria-label="Search news dispatches"
              />
              {searchQuery.trim().length > 0 ? (
                <button
                  type="button"
                  onClick={() => resetFeedBatch(setSearchQuery, '')}
                  className="ex-search-action-btn"
                  title="Clear search query"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="ex-search-action-btn"
                  title="Close search"
                  aria-label="Close search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          {view === 'latest' && (
            <div className="ex-mobile-feed-switcher" role="tablist" aria-label="Feed view mode">
              <div className="ex-mobile-feed-pills">
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'highlight'}
                  className={`ex-mobile-feed-pill ${feedMode === 'highlight' ? 'is-active' : ''}`}
                  onClick={() => resetFeedBatch(setFeedMode, 'highlight')}
                >
                  Highlight
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'all'}
                  className={`ex-mobile-feed-pill ${feedMode === 'all' ? 'is-active' : ''}`}
                  onClick={() => {
                    resetFeedBatch(setFeedMode, 'all');
                    setVisibleAllFeedCount(15);
                  }}
                >
                  All Feed
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'foryou'}
                  className={`ex-mobile-feed-pill ${feedMode === 'foryou' ? 'is-active' : ''}`}
                  onClick={() => {
                    resetFeedBatch(setFeedMode, 'foryou');
                    setVisibleAllFeedCount(15);
                  }}
                >
                  For You
                </button>
              </div>
            </div>
          )}

          <div className="ex-tabs-track-wrap">
            <nav className="ex-tabs global-nav" aria-label="Explorer sections">
              {view === 'latest' ? (
                <>
                  <button
                    type="button"
                    className={`ex-tab global-nav-link ${feedMode === 'highlight' ? 'active' : ''}`}
                    aria-current={feedMode === 'highlight' ? 'page' : undefined}
                    onClick={() => resetFeedBatch(setFeedMode, 'highlight')}
                  >
                    Highlight
                  </button>
                  <button
                    type="button"
                    className={`ex-tab global-nav-link ${feedMode === 'all' ? 'active' : ''}`}
                    aria-current={feedMode === 'all' ? 'page' : undefined}
                    onClick={() => {
                      resetFeedBatch(setFeedMode, 'all');
                      setVisibleAllFeedCount(15);
                    }}
                  >
                    All Feed
                  </button>
                  <button
                    type="button"
                    className={`ex-tab global-nav-link ${feedMode === 'foryou' ? 'active' : ''}`}
                    aria-current={feedMode === 'foryou' ? 'page' : undefined}
                    onClick={() => {
                      resetFeedBatch(setFeedMode, 'foryou');
                      setVisibleAllFeedCount(15);
                    }}
                  >
                    For You
                  </button>
                </>
              ) : (
                <>
                  <Link href="/latest" prefetch={false} className="ex-tab global-nav-link">
                    Highlight
                  </Link>
                  <Link href="/latest?mode=all" prefetch={false} className="ex-tab global-nav-link">
                    All Feed
                  </Link>
                  <Link href="/latest?mode=foryou" prefetch={false} className="ex-tab global-nav-link">
                    For You
                  </Link>
                </>
              )}
              <Link
                href="/trending"
                prefetch={false}
                className={`ex-tab global-nav-link ${view === 'trending' ? 'active' : ''}`}
                aria-current={view === 'trending' ? 'page' : undefined}
              >
                Trending
              </Link>
              <Link href="/saved" prefetch={false} className="ex-tab global-nav-link">
                Saved
              </Link>
              <Link href="/benchmarks" prefetch={false} className="ex-tab global-nav-link">
                Benchmarks
              </Link>
            </nav>
          </div>

          <div className="ex-desktop-top-actions account-slot">
            {isSearchOpen ? (
              <div className="ex-header-search-wrap" ref={desktopSearchWrapRef}>
                <Search size={14} className="ex-search-icon" />
                <input
                  ref={searchInputRef}
                  type="text"
                  autoFocus
                  placeholder="Search dispatches, companies, models..."
                  value={searchQuery}
                  onChange={(e) => resetFeedBatch(setSearchQuery, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      resetFeedBatch(setSearchQuery, '');
                      setIsSearchOpen(false);
                    }
                  }}
                  className="ex-header-search-input"
                  aria-label="Search news dispatches"
                />
                {searchQuery.trim().length > 0 && (
                  <span className="ex-search-matches-pill">
                    {displayedStories.length} {displayedStories.length === 1 ? 'match' : 'matches'}
                  </span>
                )}
                {searchQuery.trim().length > 0 ? (
                  <button
                    type="button"
                    onClick={() => resetFeedBatch(setSearchQuery, '')}
                    className="ex-search-action-btn"
                    title="Clear search query"
                    aria-label="Clear search"
                  >
                    <X size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(false)}
                    className="ex-search-action-btn"
                    title="Close search (Esc)"
                    aria-label="Close search"
                  >
                    <kbd className="ex-search-esc-kbd">ESC</kbd>
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="ex-header-icon-btn"
                onClick={() => {
                  setIsSearchOpen(true);
                  setTimeout(focusSearchInput, 50);
                }}
                title="Search news dispatches (⌘K)"
                aria-label="Search"
              >
                <Search size={16} />
              </button>
            )}
            <AccountButton iconOnly />
          </div>
        </header>

        {/* Subtoolbar with Date Slider, View-specific indicator, and Company/Topic Filters */}
        {(view === 'latest' || view === 'trending') && (
          <div className="ex-subtoolbar">
            <div className="ex-subtoolbar-inner">
              <div className={`ex-subtoolbar-left ${view === 'trending' || (view === 'latest' && feedMode !== 'highlight') ? 'is-trending' : ''}`}>
                {view === 'trending' && (
                  <div className="ex-week-range-control" aria-label={`This month: ${monthRangeStr}`}>
                    <TrendingUp size={14} className="ex-week-range-icon" aria-hidden="true" />
                    <span className="ex-week-range-label">This Month</span>
                    <span className="ex-week-range-divider" aria-hidden="true" />
                    <time className="ex-week-range-dates">{monthRangeStr}</time>
                  </div>
                )}
                {view === 'latest' && feedMode === 'all' && (
                  <div className="ex-week-range-control">
                    <Layers size={14} className="ex-week-range-icon" aria-hidden="true" />
                    <span className="ex-week-range-label">All Dates</span>
                    <span className="ex-week-range-divider" aria-hidden="true" />
                    <span className="ex-week-range-dates">Newest First</span>
                  </div>
                )}
                {view === 'latest' && feedMode === 'foryou' && (
                  <div className="ex-week-range-control">
                    <BookmarkCheck size={14} className="ex-week-range-icon" aria-hidden="true" />
                    <span className="ex-week-range-label">For You</span>
                    {isSignedIn && (
                      <>
                        <span className="ex-week-range-divider" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => setPrefsOpen((prev) => !prev)}
                          style={{ background: 'none', border: 'none', color: 'var(--fg)', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                        >
                          {prefsOpen ? 'Hide Preferences' : 'Edit Preferences'}
                        </button>
                      </>
                    )}
                  </div>
                )}
                {/* Date Slider: only shown for Highlight mode */}
                <div className="ex-date-selector">
                  {/* 1. Day Unit */}
                  <div
                    className="ex-picker-unit"
                    onMouseEnter={() => handleMouseEnter('day')}
                    onMouseLeave={handleMouseLeave}
                  >
                    <button
                      type="button"
                      className={`ex-picker-trigger ${openDropdown === 'day' ? 'is-open' : ''}`}
                      onClick={() => handlePickerTriggerClick('day')}
                      aria-haspopup="dialog"
                      aria-expanded={openDropdown === 'day'}
                    >
                      <span className="ex-picker-val">{selectedDay}</span>
                      <ChevronDown size={14} className="ex-picker-chevron" />
                    </button>

                    {openDropdown === 'day' && (
                      <div
                        className="ex-picker-dropdown ex-picker-dropdown-days"
                        onMouseEnter={() => handleMouseEnter('day')}
                        onMouseLeave={handleMouseLeave}
                      >
                        <div className="ex-picker-dropdown-header">
                          <span>Select Day — {selectedMonth} {selectedYear}</span>
                        </div>
                        <div className="ex-days-grid">
                          {Array.from({ length: daysInMonth }, (_, i) => String(i + 1)).map((d) => {
                            const hasStories = daysWithStories.has(d);
                            const isSelected = String(selectedDay).replace(/^0/, '') === d;
                            return (
                              <button
                                key={d}
                                type="button"
                                className={`ex-day-cell ${isSelected ? 'is-selected' : ''} ${hasStories ? 'has-stories' : ''}`}
                                onClick={() => {
                                  resetFeedBatch(setSelectedDay, d);
                                  setOpenDropdown(null);
                                }}
                              >
                                <span>{d}</span>
                                {hasStories && <span className="ex-story-dot" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. Month Unit */}
                  <div
                    className="ex-picker-unit"
                    onMouseEnter={() => handleMouseEnter('month')}
                    onMouseLeave={handleMouseLeave}
                  >
                    <button
                      type="button"
                      className={`ex-picker-trigger ${openDropdown === 'month' ? 'is-open' : ''}`}
                      onClick={() => handlePickerTriggerClick('month')}
                      aria-haspopup="dialog"
                      aria-expanded={openDropdown === 'month'}
                    >
                      <span className="ex-picker-val">{selectedMonth}</span>
                      <ChevronDown size={14} className="ex-picker-chevron" />
                    </button>

                    {openDropdown === 'month' && (
                      <div
                        className="ex-picker-dropdown ex-picker-dropdown-months"
                        onMouseEnter={() => handleMouseEnter('month')}
                        onMouseLeave={handleMouseLeave}
                      >
                        <div className="ex-picker-dropdown-header">
                          <span>Select Month — {selectedYear}</span>
                        </div>
                        <div className="ex-months-list">
                          {MONTHS.map((m) => {
                            const isSelected = selectedMonth.toLowerCase() === m.name.toLowerCase();
                            return (
                              <button
                                key={m.name}
                                type="button"
                                className={`ex-month-item ${isSelected ? 'is-selected' : ''}`}
                                onClick={() => {
                                  resetFeedBatch(setSelectedMonth, m.name);
                                  setOpenDropdown(null);
                                }}
                              >
                                <span>{m.fullName}</span>
                                <span className="ex-month-short">{m.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. Year Unit */}
                  <div
                    className="ex-picker-unit"
                    onMouseEnter={() => handleMouseEnter('year')}
                    onMouseLeave={handleMouseLeave}
                  >
                    <button
                      type="button"
                      className={`ex-picker-trigger ${openDropdown === 'year' ? 'is-open' : ''}`}
                      onClick={() => handlePickerTriggerClick('year')}
                      aria-haspopup="dialog"
                      aria-expanded={openDropdown === 'year'}
                    >
                      <span className="ex-picker-val">{selectedYear}</span>
                      <ChevronDown size={14} className="ex-picker-chevron" />
                    </button>

                    {openDropdown === 'year' && (
                      <div
                        className="ex-picker-dropdown ex-picker-dropdown-years"
                        onMouseEnter={() => handleMouseEnter('year')}
                        onMouseLeave={handleMouseLeave}
                      >
                        <div className="ex-picker-dropdown-header">
                          <span>Select Year</span>
                        </div>
                        <div className="ex-years-list">
                          {availableYears.map((y) => {
                            const isSelected = selectedYear === y;
                            return (
                              <button
                                key={y}
                                type="button"
                                className={`ex-year-item ${isSelected ? 'is-selected' : ''}`}
                                onClick={() => {
                                  resetFeedBatch(setSelectedYear, y);
                                  setOpenDropdown(null);
                                }}
                              >
                                <span>{y}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Mobile / tablet: one clean static date capsule, steppable
                      with the ← → buttons (no dropdowns on small screens). */}
                  <div className="ex-mobile-date-chip">
                    <button
                      type="button"
                      className="ex-mobile-date-nav"
                      onClick={handlePrevDay}
                      title="Previous Day"
                      aria-label="Previous Day"
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span className="ex-mobile-date-value" aria-live="polite" aria-atomic="true">
                      <span className="ex-mobile-date-day">{selectedDay}</span>
                      <span className="ex-mobile-date-month">{selectedMonth}</span>
                      <span className="ex-mobile-date-year">{selectedYear}</span>
                    </span>
                    <button
                      type="button"
                      className="ex-mobile-date-nav"
                      onClick={handleNextDay}
                      title="Next Day"
                      aria-label="Next Day"
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>

                  <div className="ex-date-stepper">
                    <button
                      type="button"
                      className="ex-stepper-btn"
                      onClick={handlePrevDay}
                      title="Previous Day"
                      aria-label="Previous Day"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button
                      type="button"
                      className="ex-stepper-btn"
                      onClick={handleNextDay}
                      title="Next Day"
                      aria-label="Next Day"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  {!isToday && (
                    <button type="button" className="ex-today-btn" onClick={handleGoToToday} title="Jump back to latest news today">
                      <Sparkles size={11} />
                      <span>Today</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="ex-subtoolbar-controls">
              <div className="ex-subtoolbar-center" />

              <div className={`ex-subtoolbar-right ${isFiltersOpen ? 'is-mobile-filters-open' : ''}`}>
                <button
                  type="button"
                  className="ex-mobile-filter-toggle"
                  aria-label={activeFilterCount > 0 ? `Filters, ${activeFilterCount} active` : 'Filters'}
                  aria-expanded={isFiltersOpen}
                  aria-controls="ex-mobile-filter-fields"
                  onClick={() => setIsFiltersOpen((open) => !open)}
                >
                  <Filter size={15} aria-hidden="true" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="ex-mobile-filter-count" aria-hidden="true">
                      {activeFilterCount}
                    </span>
                  )}
                  <ChevronDown
                    size={14}
                    className={`ex-mobile-filter-chevron ${isFiltersOpen ? 'is-open' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <div id="ex-mobile-filter-fields" className="ex-toolbar-filters">
                  <div className="ex-mobile-filter-field">
                    <span>Company</span>
                    <FilterSelect
                      value={selectedCompany}
                      options={COMPANY_OPTIONS}
                      onChange={(next) => resetFeedBatch(setSelectedCompany, next)}
                      ariaLabel="Filter by Company"
                    />
                  </div>

                  <div className="ex-mobile-filter-field">
                    <span>Category</span>
                    <FilterSelect
                      value={selectedTopic}
                      options={CATEGORY_OPTIONS}
                      onChange={(next) => resetFeedBatch(setSelectedTopic, next)}
                      ariaLabel="Filter by Category"
                      align="right"
                    />
                  </div>
                  {view === 'latest' && feedMode !== 'highlight' && (
                    <div className="ex-mobile-filter-field">
                      <span>Date</span>
                      <FilterSelect
                        value={selectedDateFilter}
                        options={dateFilterOptions}
                        onChange={(next) => resetFeedBatch(setSelectedDateFilter, next)}
                        ariaLabel="Filter by Date, Month, or Year"
                        align="right"
                      />
                    </div>
                  )}

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      className="ex-mobile-filter-clear"
                      onClick={() => {
                        resetFeedBatch(setSelectedCompany, 'all');
                        resetFeedBatch(setSelectedTopic, 'all');
                        resetFeedBatch(setSelectedDateFilter, 'all');
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Main Body */}
      <main className="ex-body">
        {view === 'latest' && (
          <div className="ex-page-heading">
            <h1>
              {feedMode === 'all'
                ? 'All AI News'
                : feedMode === 'foryou'
                  ? 'For You'
                  : 'Latest AI News'}
            </h1>
            <p>
              {feedMode === 'all'
                ? 'Continuous chronological stream across all dates.'
                : feedMode === 'foryou'
                  ? 'Personalized AI news based on your followed labs and topics.'
                  : 'Recent launches, research, and developments from across AI.'}
            </p>
          </div>
        )}
        {view === 'trending' && (
          <div className="ex-page-heading">
            <h1>Trending AI News</h1>
            <p>Top stories gaining attention this month.</p>
          </div>
        )}

        {view === 'latest' && feedMode === 'foryou' && isSignedIn && (
          prefsOpen ? (
            <div className="ex-following-bar" aria-label="Personalize your feed">
              <div className="ex-following-row">
                <span className="ex-following-label">Labs:</span>
                {FOLLOW_LABS.map((lab) => {
                  const active = followedLabs.includes(lab);
                  return (
                    <button
                      key={lab}
                      type="button"
                      aria-pressed={active}
                      className={`ex-following-pill ${active ? 'is-active' : ''}`}
                      onClick={() => toggleFollowLab(lab)}
                    >
                      {lab}
                    </button>
                  );
                })}
              </div>
              <div className="ex-following-row">
                <span className="ex-following-label">Topics:</span>
                {FOLLOW_TOPICS.map((topic) => {
                  const active = followedTopics.includes(topic);
                  return (
                    <button
                      key={topic}
                      type="button"
                      aria-pressed={active}
                      className={`ex-following-pill ${active ? 'is-active' : ''}`}
                      onClick={() => toggleFollowTopic(topic)}
                    >
                      {topic}
                    </button>
                  );
                })}
              </div>
              <div className="ex-following-row" style={{ justifyContent: 'space-between' }}>
                <div className="ex-following-row">
                  <span className="ex-following-label">Keywords:</span>
                  {followedKeywords.map((kw) => (
                    <button
                      key={`kw-${kw}`}
                      type="button"
                      className="ex-following-pill is-active"
                      onClick={() => removeFollowKeyword(kw)}
                      title={`Remove "${kw}"`}
                    >
                      #{kw} ×
                    </button>
                  ))}
                  <div className="ex-following-kw-form">
                    <input
                      type="text"
                      value={keywordInput}
                      onChange={(e) => setKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addFollowKeyword();
                        }
                      }}
                      placeholder="Add keyword (e.g. agents, MCP)..."
                      aria-label="Add custom keyword"
                      className="ex-following-kw-input"
                    />
                    <button
                      type="button"
                      className="ex-following-edit-btn"
                      onClick={addFollowKeyword}
                      disabled={!keywordInput.trim()}
                    >
                      + Add
                    </button>
                  </div>
                </div>
                <div className="ex-following-actions">
                  {activePrefGroupCount > 1 && (
                    <button
                      type="button"
                      className="ex-following-edit-btn"
                      onClick={() => setForYouMatchMode(forYouMatchMode === 'all' ? 'any' : 'all')}
                      title="Switch between matching all selected groups (AND) or any selected group (OR)"
                    >
                      Match: {forYouMatchMode === 'all' ? 'Strict (AND)' : 'Broad (OR)'}
                    </button>
                  )}
                  <span className="ex-following-count">
                    {allDayStories.length} {allDayStories.length === 1 ? 'match' : 'matches'}
                  </span>
                  <button
                    type="button"
                    className="ex-btn-primary"
                    style={{ padding: '6px 14px', fontSize: '0.78rem' }}
                    onClick={() => void savePreferencesToAccount()}
                  >
                    Save Preferences
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="ex-following-bar ex-following-bar--compact" aria-label="Active feed preferences">
              <div className="ex-following-compact-list">
                <span className="ex-following-label">Following:</span>
                {!hasFollowingPrefs ? (
                  <span className="ex-following-empty">All AI news (no filters set)</span>
                ) : (
                  <>
                    {followedLabs.map((lab) => (
                      <span key={`lab-${lab}`} className="ex-following-pill is-active">
                        {lab}
                      </span>
                    ))}
                    {followedTopics.map((topic) => (
                      <span key={`topic-${topic}`} className="ex-following-pill is-active">
                        {topic}
                      </span>
                    ))}
                    {followedKeywords.map((kw) => (
                      <span key={`kw-${kw}`} className="ex-following-pill is-active">
                        #{kw}
                      </span>
                    ))}
                    {activePrefGroupCount > 1 && (
                      <span className="ex-following-mode-tag">
                        {forYouMatchMode === 'any' ? 'Any match' : 'All must match'}
                      </span>
                    )}
                  </>
                )}
              </div>
              <div className="ex-following-actions">
                {prefsSavedNotice && <span className="ex-following-saved">Saved ✓</span>}
                <button
                  type="button"
                  className="ex-following-edit-btn"
                  onClick={() => setPrefsOpen(true)}
                >
                  Edit Preferences
                </button>
              </div>
            </div>
          )
        )}

        {/* 1. LATEST VIEW: The Two-Tab Highlight vs All Feed */}
        {view === 'latest' && (
          <div style={{ maxWidth: 1360, margin: '0 auto', padding: '0 20px' }}>
            {isLoadingHighlights && feedMode === 'highlight' ? (
              <div className="ex-date-loading-state" aria-live="polite" aria-busy="true">
                <NeubenchSpinner size={46} strokeWidth={4.5} />
                <div className="ex-date-loading-text">
                  <h3>Loading Intelligence Radar</h3>
                  <p>Fetching top highlights for {selectedMonth} {selectedDay}, {selectedYear}...</p>
                </div>
              </div>
            ) : feedMode === 'highlight' && highlightStories.length === 0 ? (
              <div className="ex-empty" style={{ margin: '40px auto' }}>
                <Sparkles size={36} style={{ opacity: 0.45, marginBottom: 14 }} />
                <h3>
                  {hasActiveFilters
                    ? 'No dispatches match your filters'
                    : isToday
                      ? 'No dispatches yet today'
                      : `No dispatches for ${selectedMonth} ${selectedDay}, ${selectedYear}`}
                </h3>
                <p>
                  {hasActiveFilters
                    ? 'Try another date or clear the company, topic, or search filters.'
                    : isToday
                      ? 'New stories will appear here as they are published.'
                      : 'Try another date or return to today’s feed.'}
                </p>
                <div className="ex-empty-actions">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      className="ex-btn-primary"
                      onClick={() => {
                        resetFeedBatch(setSelectedCompany, 'all');
                        resetFeedBatch(setSelectedTopic, 'all');
                        resetFeedBatch(setSearchQuery, '');
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                  {!isToday && (
                    <button type="button" className="ex-btn-primary" onClick={handleGoToToday}>
                      Return to today
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {feedMode === 'highlight' ? (
                  /* ========================================================
                     HIGHLIGHT MODE: 30-Second Executive Summary (Top 5)
                     With 5-Second Macro Narrative on Top
                     ======================================================== */
                  <div className="ex-highlight-view">
                    {/* 1. Header Banner */}
                    <div className="ex-highlight-view-header">
                      <div className="ex-highlight-header-left">
                        <div className="ex-bluf-badge">
                          <Zap size={13} className="ex-bluf-zap-icon" />
                          <span>2-Minute Executive Summary</span>
                        </div>
                        <h2 className="ex-highlight-view-title">
                          Top 5 AI Movements — {isToday ? 'Today' : `${selectedMonth} ${selectedDay}, ${selectedYear}`}
                        </h2>
                      </div>
                      <div className="ex-highlight-header-right">
                        <span className="ex-bluf-timing-tag">⚡ 2-Min Read • Zero Fluff</span>
                        {totalFeedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => resetFeedBatch(setFeedMode, 'all')}
                            className="ex-bluf-stream-btn"
                          >
                            <span>Full Stream ({totalFeedCount})</span>
                            <ArrowRight size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 2. Today's AI Moment • 5-Second Overview Box (Scannable Points) */}
                    <div className="ex-bluf-5sec-callout">
                      <div className="ex-bluf-5sec-header">
                        <div className="ex-bluf-5sec-kicker">
                          <Zap size={12} className="ex-bluf-5sec-icon" />
                          <span>Today&apos;s AI Moment • 5-Second Overview</span>
                        </div>
                        <span className="ex-bluf-5sec-sub">Scannable Executive Takeaways</span>
                      </div>

                      <ul className="ex-bluf-5sec-points">
                        {fiveSecondPoints.map((pt, pIdx) => (
                          <li key={pIdx} className="ex-bluf-5sec-point-item">
                            <span className="ex-5sec-bullet-dot" aria-hidden="true" />
                            <div className="ex-5sec-point-content">
                              <strong className="ex-5sec-point-label">{pt.label}:</strong>{' '}
                              <span className="ex-5sec-point-text">{pt.text}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* 3. Top 5 AI Moments: Individual Numbered Panels */}
                    {(() => {
                      const topFive = highlightStories.slice(0, 5);
                      if (topFive.length === 0) return null;

                      return (
                        <div className="ex-highlight-panels-list" aria-label="Top 5 Highlights">
                          {topFive.map((story, idx) => {
                            const cleanTitle = cleanTitleEditorial(story.title);
                            const entity = detectRealEntityEditorial(story.title, story.company);
                            const topic = story.topic || 'Products';
                            const summary = resolveCardSummary(story);
                            const keyPoints = (story.keyPoints ?? []).filter(Boolean).slice(0, 3);
                            const chips = extractImpactChips(story);
                            const isLast = idx === topFive.length - 1;

                            return (
                              <article key={story.id || idx} className={`ex-highlight-panel-item ${idx === 0 ? 'is-lead' : ''}`}>
                                <div className="ex-panel-rail">
                                  <span className={`ex-panel-step-num ${idx === 0 ? 'is-lead-step' : ''}`}>
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  {!isLast && <span className="ex-panel-step-line" aria-hidden="true" />}
                                </div>

                                <div className={`ex-panel-card ${idx === 0 ? 'is-lead-card' : ''}`}>
                                  <div className="ex-panel-meta-row">
                                    <span className={`ex-tag ex-tag-topic ex-topic-${getTopicSlug(topic)}`}>
                                      <span className="ex-tag-dot" />
                                      {topic}
                                    </span>
                                    {entity && (
                                      <span className={`ex-tag ex-tag-entity ex-entity-${getEntitySlug(entity)}`}>
                                        {entity}
                                      </span>
                                    )}
                                    {chips.slice(0, 2).map((chip, cIdx) => (
                                      <span key={cIdx} className={`ex-impact-chip ex-impact-chip--${chip.tone}`}>
                                        {chip.label}
                                      </span>
                                    ))}
                                    <span className="ex-panel-date">
                                      {story.date || `${selectedMonth} ${selectedDay}, ${selectedYear}`}
                                    </span>
                                  </div>

                                  <h3 className="ex-panel-title">
                                    <span>{cleanTitle}</span>
                                  </h3>

                                  {summary && <p className="ex-panel-summary">{summary}</p>}
                                  {keyPoints.length > 0 && (
                                    <ul className="ex-panel-keypoints">
                                      {keyPoints.map((pt, pIdx) => (
                                        <li key={pIdx}>{pt}</li>
                                      ))}
                                    </ul>
                                  )}

                                    <div className="ex-panel-footer">
                                      <div className="ex-panel-footer-links">
                                        {story.sourceUrl && (
                                          <a
                                            href={story.sourceUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="ex-panel-read-link"
                                          >
                                            <span>Read original article</span>
                                            <ArrowRight size={13} />
                                          </a>
                                        )}
                                        {isModelStoryForBenchmarks(story) && (
                                          <Link href="/benchmarks" className="ex-panel-bench-link">
                                            <BarChart2 size={13} aria-hidden="true" />
                                            <span>Compare Benchmarks</span>
                                          </Link>
                                        )}
                                      </div>
                                    <div className="ex-panel-actions">
                                      <UpvoteButton slug={story.slug} baseCount={story.upvoteCount ?? 0} initialVoted={localVoteSlugs.has(story.slug)} />
                                      <BookmarkButton slug={story.slug} />
                                      <ShareButton title={cleanTitle} slug={story.slug} topic={topic} sourceUrl={story.sourceUrl} />
                                    </div>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      );
                    })()}

                    {/* 4. Switcher Callout to All Feed */}
                    {totalFeedCount > 5 && (
                      <div className="ex-highlight-stream-callout">
                        <span>Looking for the complete chronological stream?</span>
                        <button
                          type="button"
                          onClick={() => resetFeedBatch(setFeedMode, 'all')}
                          className="ex-highlight-stream-link"
                        >
                          <span>Switch to All Feed ({totalFeedCount} dispatches)</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* ========================================================
                     ALL FEED / FOR YOU MODE: Continuous Chronological Stream
                     ======================================================== */
                  <div className="ex-allfeed-view">
                    {feedMode === 'foryou' && !isSignedIn ? (
                      <div className="ex-empty" style={{ margin: '40px auto' }}>
                        <BookmarkCheck size={36} style={{ opacity: 0.6, color: 'var(--accent)', marginBottom: 14 }} />
                        <h3>Personalize your For You feed</h3>
                        <p>
                          Sign in to follow your favorite AI labs and topics, and save your preferences across devices.
                        </p>
                        <div className="ex-empty-actions">
                          <button type="button" className="ex-btn-primary" onClick={openAuth}>
                            Sign in to Personalize
                          </button>
                        </div>
                      </div>
                    ) : allDayStories.length === 0 ? (
                      <div className="ex-empty" style={{ margin: '40px auto' }}>
                        <Sparkles size={36} style={{ opacity: 0.45, marginBottom: 14 }} />
                        <h3>
                          {feedMode === 'foryou'
                            ? 'No stories match your preferences yet'
                            : hasActiveFilters
                              ? 'No dispatches match your filters'
                              : 'No dispatches available'}
                        </h3>
                        <p>
                          {feedMode === 'foryou'
                            ? 'Try following more labs or topics above, or clear active filters.'
                            : 'Try clearing the company, topic, or search filters.'}
                        </p>
                        <div className="ex-empty-actions">
                          {feedMode === 'foryou' && hasFollowingPrefs && activePrefGroupCount > 1 && forYouMatchMode === 'all' && (
                            <button
                              type="button"
                              className="ex-btn-primary"
                              onClick={() => setForYouMatchMode('any')}
                            >
                              Broaden to Any Match (OR)
                            </button>
                          )}
                          {feedMode === 'foryou' && hasFollowingPrefs && (
                            <button
                              type="button"
                              className="ex-following-edit-btn"
                              onClick={clearForYouPreferences}
                            >
                              Clear Preferences
                            </button>
                          )}
                          {hasActiveFilters && (
                            <button
                              type="button"
                              className="ex-btn-primary"
                              onClick={() => {
                                resetFeedBatch(setSelectedCompany, 'all');
                                resetFeedBatch(setSelectedTopic, 'all');
                                resetFeedBatch(setSelectedDateFilter, 'all');
                                resetFeedBatch(setSearchQuery, '');
                              }}
                            >
                              Clear filters
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        {(() => {
                          const pagedAllDayStories = allDayStories.slice(0, visibleAllFeedCount);
                          const remainingCount = Math.max(0, allDayStories.length - visibleAllFeedCount);

                          return (
                            <>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 4px 12px', fontSize: '0.8rem', color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                  <span>
                                    Showing {Math.min(visibleAllFeedCount, allDayStories.length)} of {allDayStories.length} dispatches{streamHasMore ? '+' : ''} across all dates
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => resetFeedBatch(setFeedMode, 'highlight')}
                                  style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                >
                                  <Sparkles size={12} />
                                  <span>Switch to Highlights</span>
                                </button>
                              </div>

                              <div className="ex-timeline-panels-list" aria-label="All Dispatches Timeline">
                                {pagedAllDayStories.map((story, idx) => {
                                  const cleanTitle = cleanTitleOnly(story.title);
                                  const entity = detectRealEntityEditorial(story.title, story.company);
                                  const cleanSummary = resolveCardSummary(story);
                                  const isLast = idx === pagedAllDayStories.length - 1;

                                  return (
                                    <article key={story.id || idx} className="ex-timeline-panel-item">
                                      {/* Date Rail (OUTSIDE the panel card) */}
                                      <div className="ex-timeline-rail">
                                        <div className="ex-timeline-date-badge">
                                          <span className="ex-timeline-date-day">{story.day}</span>
                                          <span className="ex-timeline-date-month">{story.month}</span>
                                          <span className="ex-timeline-date-year">{story.year}</span>
                                        </div>
                                        {!isLast && <span className="ex-timeline-rail-line" />}
                                      </div>

                                      {/* Content Panel Card */}
                                      <div className="ex-panel-card">
                                        <div className="ex-panel-meta-row">
                                          <span className={`ex-tag ex-tag-topic ex-topic-${getTopicSlug(story.topic)}`}>
                                            <span className="ex-tag-dot" />
                                            {story.topic || 'Products'}
                                          </span>
                                          {entity && (
                                            <span className={`ex-tag ex-tag-entity ex-entity-${getEntitySlug(entity)}`}>
                                              {entity}
                                            </span>
                                          )}
                                        </div>

                                        <h3 className="ex-panel-title">
                                          <span>{cleanTitle}</span>
                                        </h3>

                                        {cleanSummary && (
                                          <p className="ex-panel-summary">
                                            {cleanSummary}
                                          </p>
                                        )}

                                        <div className="ex-panel-footer">
                                          <div className="ex-panel-footer-links">
                                            {story.sourceUrl && (
                                              <a
                                                href={story.sourceUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="ex-panel-read-link"
                                              >
                                                <span>Read original article</span>
                                                <ArrowRight size={13} />
                                              </a>
                                            )}
                                            {isModelStoryForBenchmarks(story) && (
                                              <Link href="/benchmarks" className="ex-panel-bench-link">
                                                <BarChart2 size={13} aria-hidden="true" />
                                                <span>Compare Benchmarks</span>
                                              </Link>
                                            )}
                                          </div>

                                          <div className="ex-panel-actions">
                                            <UpvoteButton slug={story.slug} baseCount={story.upvoteCount ?? 0} initialVoted={localVoteSlugs.has(story.slug)} />
                                            <BookmarkButton slug={story.slug} />
                                            <ShareButton title={cleanTitle} slug={story.slug} topic={story.topic} sourceUrl={story.sourceUrl} />
                                          </div>
                                        </div>
                                      </div>
                                    </article>
                                  );
                                })}
                              </div>

                              {/* Infinite Scroll Trigger Sentinel & Batch Loading Controls */}
                              {remainingCount > 0 ? (
                                <div className="ex-infinite-scroll-container">
                                  <div ref={infiniteScrollSentinelRef} className="ex-infinite-scroll-sentinel" aria-hidden="true" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsLoadingMoreBatches(true);
                                      setTimeout(() => setIsLoadingMoreBatches(false), 200);
                                      setVisibleAllFeedCount((prev) => Math.min(prev + 10, allDayStories.length));
                                    }}
                                    className="ex-load-more-btn"
                                    disabled={isLoadingMoreBatches}
                                  >
                                    {isLoadingMoreBatches ? (
                                      <>
                                        <NeubenchSpinner size={15} strokeWidth={5} />
                                        <span>Loading next 10 dispatches...</span>
                                      </>
                                    ) : (
                                      <>
                                        <span>Load 10 More Dispatches</span>
                                        <span className="ex-load-more-count">({remainingCount} remaining)</span>
                                        <ChevronDown size={14} />
                                      </>
                                    )}
                                  </button>
                                </div>
                              ) : allDayStories.length > 10 ? (
                                <div className="ex-feed-completed-badge">
                                  <span className="ex-feed-completed-check">✓</span>
                                  <span>You have caught up with all {allDayStories.length} dispatches for {selectedMonth} {selectedDay}, {selectedYear}</span>
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </>
                )}
              </div>
            )}
              </>
            )}
          </div>
        )}

        {/* 2. TRENDING VIEW: Weekly Top */}
        {view === 'trending' && (
          <div style={{ maxWidth: 1360, margin: '0 auto', padding: '0 20px' }}>
            {trendingFetchStatus === 'loading' ? (
              <div className="ex-empty ex-trending-empty" role="status" aria-live="polite" aria-busy="true">
                <NeubenchSpinner size={24} strokeWidth={4.5} />
              </div>
            ) : trendingFetchStatus === 'error' ? (
              <div className="ex-empty ex-trending-empty" role="alert">
                <h3>Could not load trending stories</h3>
                <button
                  type="button"
                  className="ex-btn-primary"
                  onClick={() => {
                    setTrendingFetchStatus('loading');
                    setTrendingRetryCount((count) => count + 1);
                  }}
                >
                  Try Again
                </button>
              </div>
            ) : trendingStories.length === 0 ? (
              <div className="ex-empty ex-trending-empty">
                <TrendingUp size={22} style={{ opacity: 0.45 }} />
                <h3>No matching stories</h3>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    className="ex-btn-primary"
                    onClick={() => {
                      resetFeedBatch(setSelectedCompany, 'all');
                      resetFeedBatch(setSelectedTopic, 'all');
                      resetFeedBatch(setSearchQuery, '');
                    }}
                  >
                    Clear filters
                  </button>
                ) : (
                  <Link href="/latest" className="ex-btn-primary">
                    Browse Latest
                  </Link>
                )}
              </div>
            ) : (

            <div className="ex-timeline-panels-list" aria-label="Trending AI Dispatches">
              {trendingStories.map((story, idx) => {
                const cleanTitle = cleanTitleOnly(story.title);
                const entity = detectRealEntityEditorial(story.title, story.company);
                const cleanSummary = resolveCardSummary(story);
                const isLast = idx === trendingStories.length - 1;

                return (
                  <article key={story.id || idx} className="ex-timeline-panel-item">
                    {/* Rank Rail (OUTSIDE the panel card) */}
                    <div className="ex-timeline-rail">
                      <div className={`ex-timeline-date-badge is-trending-rank ${idx < 3 ? 'is-lead-rank' : ''}`}>
                        <span className="ex-timeline-date-day">Rank #{idx + 1}</span>
                      </div>
                      {!isLast && <span className="ex-timeline-rail-line" />}
                    </div>

                    {/* Content Panel Card */}
                    <div className="ex-panel-card">
                      <div className="ex-panel-meta-row">
                        <time className="ex-trending-story-date" dateTime={story.date}>
                          {story.month} {story.day}, {story.year}
                        </time>
                        <span className={`ex-tag ex-tag-topic ex-topic-${getTopicSlug(story.topic)}`}>
                          <span className="ex-tag-dot" />
                          {story.topic || 'Products'}
                        </span>
                        {entity && (
                          <span className={`ex-tag ex-tag-entity ex-entity-${getEntitySlug(entity)}`}>
                            {entity}
                          </span>
                        )}
                      </div>

                      <h3 className="ex-panel-title">
                        <span>{cleanTitle}</span>
                      </h3>

                      {cleanSummary && (
                        <p className="ex-panel-summary">
                          {cleanSummary}
                        </p>
                      )}

                      <div className="ex-panel-footer">
                        <div className="ex-panel-footer-links">
                          {story.sourceUrl && (
                            <a
                              href={story.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ex-panel-read-link"
                            >
                              <span>Read original article</span>
                              <ArrowRight size={13} />
                            </a>
                          )}
                          {isModelStoryForBenchmarks(story) && (
                            <Link href="/benchmarks" className="ex-panel-bench-link">
                              <BarChart2 size={13} aria-hidden="true" />
                              <span>Compare Benchmarks</span>
                            </Link>
                          )}
                        </div>

                        <div className="ex-panel-actions">
                          <UpvoteButton slug={story.slug} baseCount={story.upvoteCount ?? 0} initialVoted={localVoteSlugs.has(story.slug)} />
                          <BookmarkButton slug={story.slug} />
                          <ShareButton title={cleanTitle} slug={story.slug} topic={story.topic} sourceUrl={story.sourceUrl} />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            )}
          </div>
        )}

      </main>
    </div>
  );
}
