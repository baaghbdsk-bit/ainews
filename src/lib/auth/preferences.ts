type Meta = Record<string, unknown>;

function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())) : [];
}

export function readPreferences(meta: Meta | undefined, stored: string | null) {
  let local: Meta = {};
  try { local = stored ? JSON.parse(stored) ?? {} : {}; } catch { /* Ignore corrupt cached settings. */ }
  const pending = Boolean(meta && local.pending === true);
  const useAccount = meta && !pending && [meta.followed_labs, meta.followed_topics, meta.followed_keywords].some(Array.isArray);
  const mode = useAccount ? meta.followed_match_mode : local.matchMode;
  return {
    labs: strings(useAccount ? meta.followed_labs : local.labs),
    topics: strings(useAccount ? meta.followed_topics : local.topics),
    keywords: strings(useAccount ? meta.followed_keywords : local.keywords),
    matchMode: mode === 'any' ? 'any' as const : 'all' as const,
    pending,
  };
}

export function mergePreferences(meta: Meta, guest: Meta) {
  const labs = strings(meta.followed_labs);
  const topics = strings(meta.followed_topics);
  const keywords = strings(meta.followed_keywords);
  const hasAccountPrefs = labs.length + topics.length + keywords.length > 0;
  const combine = (existing: string[], items: unknown) => Array.from(new Set([...existing, ...strings(items)]));
  return {
    followed_labs: combine(labs, guest.labs),
    followed_topics: combine(topics, guest.topics),
    followed_keywords: combine(keywords, guest.keywords),
    followed_match_mode: (hasAccountPrefs ? meta.followed_match_mode : guest.matchMode) === 'any' ? 'any' : 'all',
  };
}
