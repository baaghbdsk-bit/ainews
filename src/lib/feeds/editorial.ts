import { editorialReview, matchesArticle } from '../overview.ts';
import { publisherName } from '../publisher.ts';
import { extractiveSummary } from './summarize.ts';

export function reviewArticle(title: string, finalUrl: string, body: string) {
  const source = publisherName('', finalUrl);
  const deck = extractiveSummary({ title, body }).deck;
  const review = editorialReview({ title, deck, sourceUrl: finalUrl });
  const reasons = [...review.reasons];
  const related = matchesArticle(title, '', body);
  const sponsored = /^(?:sponsored (?:content|post|article)|paid partnership|advertorial|partner content)\b/im.test(body.slice(0, 500));
  if (sponsored) reasons.unshift('advertisement');
  if (!related) reasons.unshift('article-mismatch');
  if (!deck && !reasons.includes('no-usable-summary')) reasons.unshift('no-usable-summary');
  return {
    accepted: Boolean(related && !sponsored && deck && review.feed),
    reasons, source, deck, score: review.score,
  };
}
