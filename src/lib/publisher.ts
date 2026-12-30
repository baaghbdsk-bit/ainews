const discovery = /^Google News(?:\s*[-–—:]\s*.*)?$/i;

export function isDiscoverySource(name: string) {
  return discovery.test(name.trim());
}

const publishers: Record<string, string> = {
  'techcrunch.com': 'TechCrunch', 'theverge.com': 'The Verge', 'reuters.com': 'Reuters',
  'venturebeat.com': 'VentureBeat', 'arxiv.org': 'arXiv', 'wired.com': 'WIRED',
  'openai.com': 'OpenAI', 'anthropic.com': 'Anthropic', 'deepmind.google': 'Google DeepMind',
  'blog.google': 'Google', 'ai.meta.com': 'Meta', 'blogs.nvidia.com': 'NVIDIA',
  'mistral.ai': 'Mistral AI', 'x.ai': 'xAI', 'technologyreview.com': 'MIT Technology Review',
  'blogs.microsoft.com': 'Microsoft', 'machinelearning.apple.com': 'Apple',
  'yahoo.com': 'Yahoo', 'finance.yahoo.com': 'Yahoo Finance', 'asia.nikkei.com': 'Nikkei Asia',
  'tradingview.com': 'TradingView', 'siliconangle.com': 'SiliconANGLE', 'caixinglobal.com': 'Caixin Global',
  'eu.36kr.com': '36Kr', 'superpowerdaily.com': 'Superpower Daily', 'theaiinsider.tech': 'The AI Insider',
};

export function articleHost(link: string): string {
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        !host.includes('.') || /(?:\.\d+|\.local|\.internal|\.localhost)$/.test(host)) return '';
    if (/^(?:news\.google\.|consent\.google\.|accounts\.google\.|news\.yahoo\.com$|t\.co$|bit\.ly$)/.test(host)) return '';
    if (/^\/+(?:(?:index\.html?|home|news|blog|login|signin|subscribe|search|feed)\/?)?$/i.test(url.pathname) ||
        /^\/(?:tag|category|author|search|login|signin|subscribe)\//i.test(url.pathname)) return '';
    return host;
  } catch { return ''; }
}

export function publisherName(source: string, link: string, rssPublisher = '') {
  const host = articleHost(link);
  if (host) return publishers[host] ?? host;
  const publisher = rssPublisher.trim();
  if (publisher && !isDiscoverySource(publisher) && !/ai tag-filtered/i.test(publisher)) return publisher;
  return isDiscoverySource(source) ? 'Google News' : source;
}

export function attribution(title: string, link: string) {
  const host = articleHost(link);
  if (!host) return 'Original source unavailable';
  const publisher = publisherName('', link);
  if (/\b(reportedly|rumou?rs?|allegedly|leaked|in talks|unconfirmed)\b/i.test(title)) return publisher + ' · Reported claim';
  if (host === 'arxiv.org') return publisher + ' · Preprint';
  if (/^(openai\.com|anthropic\.com|deepmind\.google|blog\.google|ai\.meta\.com|mistral\.ai|x\.ai|blogs\.nvidia\.com)$/.test(host))
    return publisher + ' · Company blog';
  return publisher;
}
