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
const filler = /(?:industry observers are closely monitoring|stakeholders across the industry|ongoing evolution of the|will likely shape broader|such projected milestones|positioned to significantly influence|in (?:the )?(?:rapidly |ever.)?evolving landscape)/i;

function words(s: string) {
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
  if (/try again later|contact the (?:app|website|site) owner|cloudfront documentation|request (?:could not be satisfied|blocked)|server (?:error|unavailable)|error (?:403|404|429|502|503)|403 forbidden|security verification|checking if the site connection/i.test(text)) return true;
  return /cached snapshot|the page you were on|invalid web address|automated queries|unusual traffic|computer or network|checking your browser|verify (?:that )?you are human|access denied|captcha|^(?:markdown content|url source|final url|published time|warning|title):|!\[image|^\.\.\./i.test(text.trim());
}

function clean(title: string, text: string) {
  const headline = terms(title);
  const titleKey = words(title).join(' ');
  const kept: string[] = [];
  const seen: Set<string>[] = [];
  for (const line of sentences(text)) {
    if (isReaderArtifact(line) || filler.test(line) || /^(?:!?\s*Image \d+:|Figure\s*\||Photo credit|Source:|Caption:)/i.test(line)) continue;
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
  const fallback = deck || excerpt ? '' : clean(story.title, story.significance ?? '');
  return excerpt.length > deck.length ? excerpt : deck || fallback;
}

export function isFullOverview(text: string): boolean {
  return words(text).length >= 40 && sentences(text).length >= 2 && /[.!?]["”']?$/.test(text);
}

export function readyForHighlights(story: Story): boolean {
  return Boolean(story.sourceUrl) && isFullOverview(resolveCardSummary(story));
}

export function readyForFeed(story: Story): boolean {
  return Boolean(story.sourceUrl && (resolveCardSummary(story) || /^breaking:\s+\S/i.test(story.title)));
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
    const text = point.text.trim();
    if (!evidence || !/[.!?]["”']?$/.test(text) || sentences(text).length !== 1) return '';
    const facts = terms(evidence);
    const tokens = terms(text);
    if ([...tokens].filter(w => facts.has(w)).length < tokens.size * 0.45) return '';
    if (quantities(text).some(n => !quantities(evidence).includes(n))) return '';
    if (uncertain.test(evidence) !== uncertain.test(text) || denial.test(evidence) !== denial.test(text)) return '';
    lines.push(text);
  }
  const deck = clean(title, lines.join(' '));
  if (uncertain.test(title) && !uncertain.test(deck)) return '';
  if (denial.test(title) && !denial.test(deck)) return '';
  return isFullOverview(deck) && sentences(deck).length === lines.length ? deck : '';
}
