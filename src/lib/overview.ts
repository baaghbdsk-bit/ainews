import { articleHost } from './publisher.ts';

type Story = {
  title: string;
  deck?: string | null;
  summary?: string | null;
  significance?: string | null;
  sourceUrl?: string;
};

const noise = /\b(?:subscribe to|sign up for|all rights reserved|accept cookies|read the full (?:article|story)|trending on hacker news|this article (?:first )?appeared|enable javascript|marks a significant milestone|game.changer|ever.evolving landscape)\b/i;
const uncertain = /\b(?:cannot|denies|denied|deny|no|not|never|false|rumou?rs?|reportedly|allegedly|might|could|may|unconfirmed|disputed|claims?|plans?|proposed)\b|n['’]t\b/i;
const denial = /\b(?:cannot|denies|denied|deny|no|not|never|false|without|disputed)\b|n['’]t\b/i;
const promotion = /\b(?:sponsored (?:post|content|article)|paid partnership|partner content|advertorial|buy now|book a demo|start your free trial|limited.time offer|use (?:our |promo )?code|join our (?:community|webinar)|click here|shop now|request a demo)\b/i;
const commentary = /\b(?:underscores? (?:the|a) (?:growing|increasing)|highlights? (?:the )?emerging competitive|by drawing a distinct line|ultimately,? this|only time will tell|this (?:move|development) (?:signals|highlights|underscores)|rapidly changing world of|revolutionary breakthrough|cutting.edge solution|unprecedented leap)\b/i;
const filler = /(?:industry observers are closely monitoring|stakeholders across the industry|ongoing evolution of the|will likely shape broader|such projected milestones|positioned to significantly influence|in (?:the )?(?:rapidly |ever.)?evolving landscape)/i;

function words(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function terms(s: string) {
  return new Set(words(s).filter(w => !/^(?:a|an|the|and|its|to|for|in|of|on|as|is|has|have|with|this|that|it|new|now|just|announced|today|was|by|at|from)$/.test(w)));
}

export function sentences(text: string): string[] {
  return text.replace(/\s+/g, ' ').trim().split(/(?<!\b[A-Z]\.)(?<=[.!?]["”']?)\s+(?=[A-Z0-9“"(])/u).filter(Boolean);
}

function overlaps(a: Set<string>, b: Set<string>, threshold: number) {
  const shared = [...a].filter(w => b.has(w)).length;
  return shared >= threshold * Math.max(1, a.size, b.size);
}

export function isReaderArtifact(text: string) {
  if (/\b(?:it can be seen that|in conclusion,|unlock the power of|subscribe to continue reading|already a subscriber|sign in to continue)\b/i.test(text)) return true;
  if (/\b[a-z]{4,}[A-Z][a-z]{3,}\b/.test(text) && /\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.$/.test(text)) return true;
  if (/try again later|contact the (?:app|website|site) owner|cloudfront documentation|request (?:could not be satisfied|blocked)|server (?:error|unavailable)|error (?:403|404|429|502|503)|403 forbidden|security verification|checking if the site connection/i.test(text)) return true;
  return /cached snapshot|the page you were on|invalid web address|automated queries|unusual traffic|computer or network|checking your browser|verify (?:that )?you are human|access denied|captcha|^(?:markdown content|url source|final url|published time|warning|title):|!\[image|^\.\.\./i.test(text.trim());
}

function clean(title: string, text: string) {
  const headline = terms(title);
  const titleKey = words(title).join(' ');
  const kept: string[] = [];
  const seen: Set<string>[] = [];
  for (const line of sentences(text)) {
    if (promotion.test(line) || commentary.test(line) || isReaderArtifact(line) || filler.test(line) || /^(?:!?\s*Image \d+:|Figure\s*\||Photo credit|Source:|Caption:)/i.test(line)) continue;
    if (/\bstock (?:rose|fell|jumped|slid)\b/i.test(line) && !/\b(?:stock|shares|market|IPO|investor)\b/i.test(title)) continue;
    if (/\barrives (?:at|to) (?:a |the )?court\b/i.test(line) || /\b[A-Z]\.$/.test(line)) continue;
    const key = words(line).join(' ');
    if (titleKey && (titleKey.startsWith(key) || (key.startsWith(titleKey) && words(line).length <= words(title).length + 6))) continue;
    if (noise.test(line) || !/[.!?]["”')\]]?$/.test(line) || /\.{3}["”']?$/.test(line) || /https?:\/\/|<[^>]+>/i.test(line)) continue;
    const tokens = terms(line);
    const added = [...tokens].filter(w => !headline.has(w));
    if (tokens.size < 4 || added.length < 3 || overlaps(tokens, headline, 0.78)) continue;
    if (titleKey && headline.size >= 6 && added.length <= 4 && tokens.size - added.length >= headline.size * 0.6) continue;
    if (seen.some(previous => overlaps(previous, tokens, 0.72))) continue;
    if (words(line).length > 65) continue;
    if (kept.length >= 2 && words(kept.join(' ')).length >= 85) break;
    if (kept.join(' ').length + line.length > 850 || kept.length === 5) break;
    kept.push(line);
    seen.push(tokens);
  }
  const result = kept.join(' ');
  return words(result).length >= 9 ? result : '';
}

export function resolveCardSummary(story: Story): string {
  const deck = clean(story.title, story.deck ?? '');
  if (isFullOverview(deck)) return deck;
  const excerpt = clean(story.title, story.summary ?? '');
  return excerpt.length > deck.length ? excerpt : deck;
}

export function isFullOverview(text: string): boolean {
  return words(text).length >= 40 && sentences(text).length >= 2 && /[.!?]["”']?$/.test(text);
}

export function editorialReview(story: Story) {
  const summary = resolveCardSummary(story);
  const host = articleHost(story.sourceUrl ?? '');
  const reasons: string[] = [];
  if (!host) reasons.push('missing-direct-article');
  if (!story.title.trim() || isReaderArtifact(story.title)) reasons.push('invalid-headline');
  if (promotion.test(story.title) || /\b(?:sponsored (?:content|post)|advertorial|paid partnership)\b/i.test(story.summary ?? ''))
    reasons.push('advertisement');
  const breaking = /^breaking:\s+\S/i.test(story.title);
  if (!summary && !breaking) reasons.push('no-usable-summary');
  const full = isFullOverview(summary);
  const length = words(summary).length;
  const headline = terms(story.title);
  const distinct = [...terms(summary)].filter(word => !headline.has(word)).length;
  const community = /^(?:news\.ycombinator\.com|reddit\.com|x\.com|twitter\.com|facebook\.com)$/.test(host);
  // A triage score for editors. Evidence checks on generated text run separately.
  const score = (host ? 30 : 0) + (distinct >= 8 ? 20 : distinct >= 3 ? 10 : 0) +
    (length >= 25 ? 15 : length >= 12 ? 10 : 0) + (summary ? 15 : 0) +
    (sentences(summary).length >= 2 ? 10 : 0) + (full ? 10 : 0);
  if (community) reasons.push('needs-independent-source');
  const feed = reasons.length === 0 && (score >= 70 || breaking);
  if (score < 70) reasons.push('low-detail');
  if (!full) reasons.push('short-overview');
  return { score, reasons, feed, highlights: feed && full && score >= 85 };
}

export function readyForHighlights(story: Story): boolean {
  return editorialReview(story).highlights;
}

export function readyForFeed(story: Story): boolean {
  return editorialReview(story).feed;
}

export function matchesArticle(title: string, pageTitle: string, body: string) {
  if (isReaderArtifact(pageTitle) || promotion.test(pageTitle)) return false;
  const topic = [...terms(title)].filter(w => w.length >= 3 && !/^(?:new|launches|releases|announces|introduces|unveils|news|says)$/.test(w));
  const heading = terms(pageTitle);
  const content = terms(body.slice(0, 4000));
  const shared = topic.filter(w => heading.has(w) || content.has(w));
  return topic.length > 0 && shared.length >= Math.min(topic.length, Math.max(2, Math.ceil(topic.length * .35))) &&
    (!heading.size || topic.some(w => heading.has(w))) && topic.some(w => content.has(w));
}

function quantities(text: string): string[] {
  return text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1').match(/[$€£]?\d+(?:\.\d+)?(?:%|\s?(?:trillion|billion|million|thousand|bn|gb|mb|tb|k|m|b)\b)?/g) ?? [];
}

// Each paraphrase cites a source sentence. Reject weak matches and changed figures.
export function validateOverview(title: string, source: string[], raw: unknown): string {
  if (!raw || typeof raw !== 'object' || !('points' in raw) || !Array.isArray(raw.points)) return '';
  if (raw.points.length < 2 || raw.points.length > 5) return '';
  const lines: string[] = [];
  for (const point of raw.points) {
    if (!Number.isInteger(point?.source) || typeof point.text !== 'string') return '';
    const evidence = source[point.source];
    const text: string = point.text.trim();
    if (!evidence || !/[.!?]["”']?$/.test(text) || sentences(text).length !== 1) return '';
    const facts = terms(evidence);
    const tokens = terms(text);
    if ([...tokens].filter(w => facts.has(w)).length < tokens.size * 0.65) return '';
    if (quantities(text).some(n => !quantities(evidence).includes(n))) return '';
    if (uncertain.test(evidence) !== uncertain.test(text) || denial.test(evidence) !== denial.test(text)) return '';
    const names = text.match(/\b(?:[A-Z]{2,}[a-z]*|[A-Z][a-z]+[A-Z]\w*|[A-Z][a-z]{2,})\b/g) ?? [];
    if (names.some(name => !facts.has(name.toLowerCase()) && !/^(?:The|With|For|Its|This|That|Users|Developers|Researchers|They|These|From|Under|After|Before|According)$/.test(name) && !words(evidence).includes(name.toLowerCase()))) return '';
    if (/\b(?:said|says|according to|estimates?|expects?|predicts?)\b/i.test(evidence) &&
        !/\b(?:said|says|according to|estimates?|expects?|predicts?)\b/i.test(text)) return '';
    lines.push(text);
  }
  const deck = clean(title, lines.join(' '));
  if (uncertain.test(title) && !uncertain.test(deck)) return '';
  if (denial.test(title) && !denial.test(deck)) return '';
  return isFullOverview(deck) && sentences(deck).length === lines.length ? deck : '';
}
