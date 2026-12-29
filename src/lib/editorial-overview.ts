const PUBLISHER_SUFFIX_REGEX =
  /\s*[-–—|:]\s*(?:The Tech Buzz|shattered\.io|Oncodaily|ad-hoc-news\.de|Unite\.AI|Inven Global|BigGo Finance|https?:\/\/tech-insider\.org\/?|tech-insider\.org|Security Affairs|Kingy AI|Tech in Asia|news\.lavx\.hu|Bloomberg\.com|Bloomberg|Yahoo|MyNewsLA\.com|Reuters|TechCrunch|The Verge|VentureBeat|Forbes|CNBC|ZDNET|Ars Technica|Wired|Google News|AP|36氪|GBHackers|Basic Tutorials|Stocktwits|Rappler|Gasgoo|Fello AI|MarkTechPost|Semafor|AiThority|Inshorts|24\/7 Wall St\.?).*/i;

const LEADING_CLICKBAIT_PREFIX =
  /^(?:exclusive\s*\/\s*|exclusive:\s*|watch\s*:\s*|update\s*:\s*)/i;

/**
 * Cleans the headline title: removes publisher suffixes (e.g. "- MarkTechPost",
 * "- Semafor"), clickbait prefixes ("Exclusive / "), and year tags while
 * preserving numeric and currency characters like $11B.
 */
export function cleanTitleEditorial(title: string): string {
  if (!title) return '';
  let cleaned = title
    .replace(PUBLISHER_SUFFIX_REGEX, '')
    .replace(LEADING_CLICKBAIT_PREFIX, '')
    .replace(/\s*\[202\d\]/gi, '');

  // Generically strip any remaining trailing " - Publisher Name" or " | Publisher Name"
  // (e.g. "- MarkTechPost", "- TechRadar", "| Wired") when the main headline is intact.
  const trailingMatch = cleaned.match(/^(.{20,}?)\s+[-–—|]\s+([A-Z0-9][A-Za-z0-9.&'’\s/]{1,42})$/);
  if (trailingMatch && trailingMatch[2].split(/\s+/).length <= 5) {
    cleaned = trailingMatch[1];
  }

  return cleaned.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Accurately detects the primary entity or lab behind a story from the headline.
 */
export function detectRealEntityEditorial(title: string, fallbackCompany?: string): string {
  const t = (title || '')
    .toLowerCase()
    .replace(/\b(?:openai|google\s+deepmind|deepmind|google|anthropic|meta|nvidia|deepseek|mistral|microsoft|apple|xai|amazon|aws)[-\s]?level\b/gi, ' ')
    .replace(/\b(?:rival(?:ing|s)?|beat(?:s|ing)?|outperform(?:s|ing)?|compar(?:ed|ing)\s+to)\s+(?:openai|google\s+deepmind|deepmind|google|anthropic|meta|nvidia|deepseek|mistral|microsoft|apple|xai)\b/gi, ' ');
  if (t.includes('asml')) return 'ASML';
  if (t.includes('tsmc')) return 'TSMC';
  if (t.includes('nvidia') || t.includes('blackwell') || t.includes('rubin')) return 'NVIDIA';
  if (t.includes('openai') || t.includes('chatgpt') || t.includes('gpt-') || t.includes('gpt 5') || t.includes('gpt 6') || t.includes('astra')) return 'OpenAI';
  if (t.includes('anthropic') || t.includes('claude')) return 'Anthropic';
  if (t.includes('deepmind') || t.includes('gemini') || t.includes('codemender') || t.includes('genie')) return 'Google DeepMind';
  if (t.includes('deepseek')) return 'DeepSeek';
  if (t.includes('mistral') || t.includes('le chat')) return 'Mistral AI';
  if (t.includes('meta') || t.includes('llama') || t.includes('zuckerberg') || t.includes('muse')) return 'Meta';
  if (t.includes('microsoft') || t.includes('copilot') || t.includes('azure')) return 'Microsoft';
  if (t.includes('apple') && !t.includes('tencent')) return 'Apple';
  if (t.includes('amazon') || t.includes('aws') || t.includes('bedrock')) return 'Amazon AWS';
  if (t.includes('crusoe')) return 'Crusoe / Google';
  if (t.includes('thinking machines') || t.includes('inkling')) return 'Thinking Machines';
  if (t.includes('alibaba') || t.includes('qwen')) return 'Alibaba Qwen';
  if (t.includes('tencent')) return 'Tencent';
  if (t.includes('baidu')) return 'Baidu';
  if (t.includes('xai') || t.includes('grok')) return 'xAI';
  if (t.includes('intel')) return 'Intel';
  if (t.includes('amd')) return 'AMD';
  if (t.includes('qualcomm')) return 'Qualcomm';
  if (t.includes('arm')) return 'Arm';
  if (t.includes('oracle')) return 'Oracle';
  if (t.includes('cohere')) return 'Cohere';
  if (t.includes('perplexity')) return 'Perplexity';
  if (t.includes('scale ai')) return 'Scale AI';
  if (t.includes('cursor')) return 'Cursor';
  if (t.includes('hugging face') || t.includes('huggingface')) return 'Hugging Face';
  if (t.includes('google') && !t.includes('google news')) return 'Google';

  if (fallbackCompany) {
    const fc = fallbackCompany.trim();
    const fcLower = fc.toLowerCase();
    if (!['google', 'google news', 'ai', 'general', 'news', 'tech', 'source', 'mistral', 'openai'].includes(fcLower)) {
      return fc;
    }
  }
  return '';
}
