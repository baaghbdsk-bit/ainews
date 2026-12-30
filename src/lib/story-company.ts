/**
 * Company / organisation extraction for timeline stories.
 *
 * Ingested stories from RSS feeds rarely carry a structured `company` field, so
 * we derive one by matching known AI companies / organisations against the
 * story's title, summary, body and source. The list is deliberately broad but
 * not exhaustive — it covers the organisations that actually appear in our
 * feeds (Anthropic, OpenAI, Google, DeepSeek, NVIDIA, European Commission,
 * Council of the European Union, AWS, Mistral, Cohere, …).
 *
 * Matches are whole-word, case-insensitive, and longer names win (so "Google
 * DeepMind" beats "Google"). Returns `undefined` when nothing matches, so
 * callers can fall back gracefully.
 */

const COMPANY_LIST = [
  'DeepSeek',
  'Anthropic',
  'OpenAI',
  'Google DeepMind',
  'DeepMind',
  'Google',
  'xAI',
  'Meta',
  'Microsoft',
  'NVIDIA',
  'Amazon',
  'AWS',
  'Apple',
  'Cohere',
  'Mistral AI',
  'Mistral',
  'Hugging Face',
  'Perplexity AI',
  'Perplexity',
  'Stability AI',
  'Character AI',
  'Inflection AI',
  'Adept',
  'Replit',
  'Scale AI',
  'Groq',
  'Cerebras',
  'SambaNova',
  'Together AI',
  'Fireworks AI',
  'Anyscale',
  'Databricks',
  'Snowflake',
  'Palantir',
  'Cursor',
  'Cognition',
  'Poolside',
  'Decart',
  'Runway',
  'Midjourney',
  'ElevenLabs',
  'Harvey',
  'Alibaba',
  'Qwen',
  'Tencent',
  'Baidu',
  'Sakana AI',
  'Kyutai',
  // Regulators / public bodies
  'European Commission',
  'Council of the European Union',
  'European Parliament',
  'U.S. Department of Commerce',
  'Bureau of Industry and Security',
  'UK AI Safety Institute',
  'AISI',
  // News / research outlets (kept as sources only when they appear as a company)
  'TechCrunch',
  'MIT Technology Review',
  'The Verge',
  'Wired',
  'Ars Technica',
  'VentureBeat',
  'The Batch',
  'Import AI',
].sort((a, b) => b.length - a.length);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPANY_PATTERNS = COMPANY_LIST.map((name) => ({
  name,
  re: new RegExp(`\\b${escapeRegExp(name.toLowerCase())}\\b`),
}));

const PRODUCT_TO_COMPANY: { company: string; re: RegExp }[] = [
  { company: 'OpenAI', re: /\b(?:chatgpt|gpt(?:[-\s]?\d+(?:\.\d+)?)?|sora|dall-e)\b/ },
  { company: 'Anthropic', re: /\bclaude\b/ },
  { company: 'Google', re: /\bgemini\b/ },
  { company: 'Meta', re: /\bllama\b/ },
  { company: 'xAI', re: /\bgrok\b/ },
  { company: 'Microsoft', re: /\bcopilot\b/ },
];

/**
 * Returns the best-matching company/organisation for a story, or `undefined`.
 * Longer names are checked first so "Google DeepMind" is preferred over "Google".
 */
export function extractCompany(input: {
  title?: string | null;
  summary?: string | null;
  body?: string | null;
  source?: string | null;
}): string | undefined {
  const haystack = [
    input.title ?? '',
    input.summary ?? '',
    input.body ?? '',
    /^Google News\b/i.test(input.source ?? '') ? '' : input.source ?? '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\b(?:openai|google\s+deepmind|deepmind|google|anthropic|meta|nvidia|deepseek|mistral|microsoft|apple|xai|amazon|aws)[-\s]?level\b/gi, ' ')
    .replace(/\b(?:rival(?:ing|s)?|beat(?:s|ing)?|outperform(?:s|ing)?|compar(?:ed|ing)\s+to)\s+(?:openai|google\s+deepmind|deepmind|google|anthropic|meta|nvidia|deepseek|mistral|microsoft|apple|xai)\b/gi, ' ');

  for (const { name, re } of COMPANY_PATTERNS) {
    if (re.test(haystack)) return name;
  }
  for (const { company, re } of PRODUCT_TO_COMPANY) {
    if (re.test(haystack)) return company;
  }
  return undefined;
}
