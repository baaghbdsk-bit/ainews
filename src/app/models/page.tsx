import Link from 'next/link';
import { SiteHeader } from '@/app/site-header';
import { AI_MODELS_DATA } from '@/lib/benchmarks/data';
import './models.css';

export const metadata = { title: 'AI model directory · NeuBench', alternates: { canonical: '/models' } };

export default async function Directory({searchParams}: {searchParams: Promise<{q?: string}>}) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q.trim().slice(0,100) : '';
  const models = AI_MODELS_DATA.filter(m => [m.name, m.id, m.developer].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a,b) => a.developer.localeCompare(b.developer) || a.name.localeCompare(b.name));
  return <main className="site-frame archive-page">
    <SiteHeader className="story-article-topbar" />
    <div className="model-profile-page">
      <Link href="/benchmarks">← Compare models</Link>
      <h1>AI model directory</h1>
      <form className="model-profile-search" action="/models" role="search">
        <input type="search" name="q" defaultValue={q} maxLength={100} placeholder="Model or developer" aria-label="Model or developer" />
        <button>Search</button>
      </form>
      <p>{models.length} of {AI_MODELS_DATA.length} models {q && <Link href="/models">Clear search</Link>}</p>
      {models.map(m => {
        const count = Object.keys(m.benchmarks).length;
        return <Link key={m.id} className="model-profile-item" href={'/models/' + m.id} prefetch={false}>
          <strong>{m.name}</strong><span>{m.developer}</span><span>{count || 'No'} {count === 1 ? 'result' : 'results'} →</span>
        </Link>;
      })}
    </div>
  </main>;
}
