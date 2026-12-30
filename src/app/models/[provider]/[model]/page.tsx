import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteHeader } from '@/app/site-header';
import { AI_MODELS_DATA, BENCHMARK_DEFINITIONS, PREVIOUS_SNAPSHOT } from '@/lib/benchmarks/data';
import { alternatives, profileResults } from '@/lib/benchmarks/profile';
import { monthlyCost } from '@/lib/benchmarks/finder';
import type { AIModelRecord } from '@/lib/benchmarks/types';
import { matchedModelIds } from '@/lib/benchmarks/news';
import { getMergedTimeline } from '@/lib/timeline';
import { Price } from '../../price';
import '../../models.css';

type Props = { params: Promise<{ provider: string; model: string }>; searchParams: Promise<{ test?: string }> };

async function resolveModel(params: Props['params']) {
  const {provider, model} = await params;
  return AI_MODELS_DATA.find(m => m.id === provider + '/' + model) ?? notFound();
}

export async function generateMetadata({params}: Props) {
  const m = await resolveModel(params);
  return {
    title: m.name + ' benchmarks, pricing and alternatives · NeuBench',
    description: 'Review ' + m.developer + '’s ' + m.name + ' specifications, published results, API costs and coverage on NeuBench.',
    alternates: { canonical: '/models/' + m.id },
  };
}

async function News({model}: {model: AIModelRecord}) {
  const timeline = await getMergedTimeline().catch(() => null);
  if (!timeline) return <p>News is temporarily unavailable.</p>;
  const stories = timeline
    .filter(story => /^https?:\/\//i.test(story.sourceUrl) && matchedModelIds(story.title, story.summary).includes(model.id))
    .sort((a,b) => b.date.localeCompare(a.date)).slice(0, 5);
  if (!stories.length) return <p>No recent stories mention this model by name.</p>;
  return stories.map(story => <a className="model-profile-item" key={story.id} href={story.sourceUrl} target="_blank" rel="noopener noreferrer">
    <strong>{story.title}</strong><span>{story.source}</span><time>{story.date}</time>
  </a>);
}

function cost(value: number | null) {
  return value === null ? 'Price unavailable' : '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 5 });
}

export default async function Profile({params, searchParams}: Props) {
  const m = await resolveModel(params);
  const rows = profileResults(m);
  const {test} = await searchParams;
  const focus = rows.find(row => row.id === test) ?? rows[0];
  const peers = focus ? alternatives(m, focus.id) : [];
  const active = Object.keys(BENCHMARK_DEFINITIONS).filter(key => AI_MODELS_DATA.some(other => other.benchmarks[key]));
  const missing = active.filter(key => !m.benchmarks[key]).map(key => BENCHMARK_DEFINITIONS[key].shortName);
  const strength = rows.find(row => row.total >= 5 && row.fraction <= 0.25);
  const weaker = rows.findLast(row => row.total >= 5 && row.fraction > 0.5);
  const url = '/models/' + m.id;
  const capabilities = m.specs.capabilities.filter(c => c !== 'Efficient' && c !== 'General');
  const fallback = capabilities.length
    ? 'The catalogue lists ' + capabilities.map(c => c.toLowerCase()).join(', ') + ' among the capabilities of ' + m.name + '.'
    : m.name + ' is a ' + (m.specs.isOpenWeights ? 'downloadable' : 'hosted') + ' model from ' + m.developer + '.';
  const overview = m.tagline && !/[[\]*#]/.test(m.tagline) && /[.!?]$/.test(m.tagline) && !m.tagline.endsWith('...') ? m.tagline : '';
  return <main className="site-frame archive-page">
    <SiteHeader className="story-article-topbar" />
    <article className="model-profile-page">
      <nav><Link href="/models">← All models</Link>
        <Link href={rows.length ? '/benchmarks?models=' + encodeURIComponent(m.id) : '/benchmarks'}>Benchmark explorer →</Link>
      </nav>
      <p>{m.developer} · Released {m.specs.releaseDate}</p>
      <h1>{m.name}</h1>
      <p className="model-profile-lead">{overview || fallback}</p>
      <p>{m.specs.isOpenWeights ? 'Open weights' : 'Proprietary API'} · Context window · {m.specs.displayContext}{overview && capabilities.length > 0 && ' · ' + capabilities.join(' · ')}</p>
      <nav><a href={m.officialSourceUrl} target="_blank" rel="noopener noreferrer">OpenRouter listing ↗</a>
        {m.officialDocumentationUrl && <a href={m.officialDocumentationUrl} target="_blank" rel="noopener noreferrer">Model documentation ↗</a>}
      </nav>
      <section>
        <h2>Benchmark results</h2>
        <p>As of {m.lastAuditedDate} · {rows.length} of {active.length} tests reported</p>
        {strength && <p><strong>Top quarter</strong> · {strength.definition.name} · Rank {strength.rank} of {strength.total}. {strength.definition.whatItMeasures}</p>}
        {weaker && <p><strong>Below the midpoint</strong> · Rank {weaker.rank} of {weaker.total} on {weaker.definition.name}. {weaker.definition.limitations}</p>}
        {!rows.length && <p>There are no scores to support a performance ranking or a recommendation yet.</p>}
        {missing.length > 0 && rows.length > 0 && <p>Missing results · {missing.join(', ')}</p>}
        {rows.length > 0 && <>
          <p>Ranks include only models with a result on that test. Select a score to open its source.</p>
          {rows.map(({id, result, definition, rank, tied, total, change, previous}) =>
            <div className="model-profile-score" key={id}>
              <div><strong>{definition.name}</strong><small>{result.evaluator}</small></div>
              <div><a href={result.sourceUrl} target="_blank" rel="noopener noreferrer">{result.displayValue} ↗</a>
                <small>{tied > 1 ? 'Tied ' : ''}#{rank} of {total}</small></div>
              <span>{change === null ? 'No prior match' : change === 0 ? 'Unchanged' :
                'From ' + previous + ' (' + (change > 0 ? '+' : '') + change + (definition.unit === '%' ? ' pp' : ' ' + definition.unit) + ')'}</span>
            </div>)}
          {PREVIOUS_SNAPSHOT.date && <p>Changes since {PREVIOUS_SNAPSHOT.date} use matching tests and sources. A retest can change a score. “pp” means percentage points.</p>}
        </>}
      </section>
      <Price pricing={m.pricing} />
      {focus && <section id="alternatives">
        <h2>Alternatives</h2>
        <nav aria-label="Test for alternatives">{rows.map(row => <Link key={row.id} prefetch={false}
          aria-current={row.id === focus.id ? 'true' : undefined}
          href={url + '?test=' + row.id + '#alternatives'}>{row.definition.shortName}</Link>)}</nav>
        <p>{focus.definition.name} · {m.name} scored {focus.result.displayValue}. {focus.definition.limitations}</p>
        <p>For consistent comparisons, all prices here use 1M input and 250K output tokens. {m.name} · {cost(monthlyCost(m, 1, 0.25))}</p>
        {!peers.length && <p>No other models report this test.</p>}
        {peers.map(other => <div key={other.id} className="model-profile-score">
          <div><Link href={'/models/' + other.id}>{other.name}</Link><small>{other.reason}</small></div>
          <div>{other.display}<small>{cost(other.cost)}</small></div>
          <Link href={'/benchmarks?' + new URLSearchParams({ models: m.id + ',' + other.id, tests: focus.id })}>Compare →</Link>
        </div>)}
      </section>}
      <section>
        <h2>Related news</h2>
        <Suspense fallback={<p>Checking recent headlines…</p>}><News model={m} /></Suspense>
        <Link href="/latest">Browse all news →</Link>
      </section>
    </article>
  </main>;
}
