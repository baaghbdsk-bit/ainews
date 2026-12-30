import type { TimelineStoryDisplay as Story } from './timeline';
import { scoreDigestStory } from './digest-priority.ts';

export type Entry = { collection?: string; note?: string; done?: boolean };
export type Reader = {
  entries: Record<string, Entry>;
  read: string[];
  hidden: string[];
  models: string[];
  events: string[];
  topics: string[];
  acknowledged: string[];
  compact: boolean;
  visited: string[];
};
export const blank: Reader = {entries:{},read:[],hidden:[],models:[],events:[],topics:[],acknowledged:[],compact:false,visited:[]};
export function toggle(values:string[], key:string) {
  return values.includes(key) ? values.filter(v=>v!==key) : [key,...values];
}

export function trend(story: Story, today: string) {
  const age = (Date.parse(today) - Date.parse(story.date)) / 86400000;
  const votes = Math.max(0,story.upvoteCount ?? 0);
  const sources = story.coverageCount ?? 1;
  const base = scoreDigestStory({...story, coverageCount:1, upvoteCount:0} as Story);
  const editorial = Math.min(40,Math.max(0,base * 0.55));
  const coverage = Math.min(40,Math.log2(sources) * 15);
  const engagement = Math.min(20,Math.log2(1 + votes) * 5);
  const score = (10 + editorial + coverage + engagement) * Math.pow(0.5, age / 4);
  const reasons = [age === 0 ? 'Today' : age === 1 ? 'Yesterday' : age + ' days ago',
    sources > 1 && sources + ' source domains', editorial >= 25 && 'High editorial relevance',
    votes > 0 && votes + (votes === 1 ? ' vote' : ' votes')];
  return {age, score, reason:reasons.filter(Boolean).join(' · ')};
}

export function interests(story:Story, labs:string[], topics:string[], keywords:string[], models:string[]) {
  const text = [story.title,story.summary,story.company].join(' ').toLowerCase();
  const company = [story.title,story.company].join(' ').toLowerCase();
  const groups = [
    [labs, labs.filter(lab=>company.includes(lab.toLowerCase()))],
    [topics, topics.filter(t=>story.topic?.toLowerCase()===t.toLowerCase())],
    [keywords, keywords.filter(k=>text.includes(k.toLowerCase()))],
    [models, (story.relatedModels ?? []).filter(m=>models.includes(m.id)).map(m=>m.name)],
  ];
  return groups.filter(([selected])=>selected.length).map(([,matched])=>matched);
}

export function earlierStory(story:Story, other:Story) {
  if (other.date >= story.date || other.slug === story.slug) return false;
  if (story.relatedModels?.length) return story.relatedModels.some(m=>other.relatedModels?.some(n=>n.id===m.id));
  if (!story.company || story.company !== other.company || story.topic !== other.topic) return false;
  const terms = new Set(story.title.toLowerCase().match(/[a-z0-9]{5,}/g));
  return (other.title.toLowerCase().match(/[a-z0-9]{5,}/g) ?? []).filter(t=>terms.has(t)).length >= 2;
}
