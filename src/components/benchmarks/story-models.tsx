import { PhoneDetails } from '../reading-layout';
import Link from 'next/link';
import type { StoryModel } from '@/lib/benchmarks/news';
import './story-models.css';

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 4,
});

function comparison(ids: string[], test: string) {
  return '/benchmarks?' + new URLSearchParams({ models: ids.join(','), tests: test });
}

export function StoryModels({ models }: { models?: StoryModel[] }) {
  if (!models?.length) return null;
  const first = models[0].result;
  const common = models.length > 1 && first && models.every(m => m.result?.test === first.test);
  return <PhoneDetails title={models.length === 1 ? models[0].name + " · Model details" : "Compare models (" + models.length + ")"}><aside className="story-models" aria-label="Models in this story">
    {models.map(m => (
      <div key={m.id} className="story-model-line">
        <div>
          <Link href={'/models/' + m.id} prefetch={false}>{m.name} →</Link>
          <span>{m.developer}</span>
        </div>
        <div>
          {m.result ? <span>{m.result.label} <strong>{m.result.value}</strong></span> : <span>No reported benchmark score</span>}
          {m.input !== null && m.output !== null ?
            <span>{dollars.format(m.input)} input · {dollars.format(m.output)} output per 1M tokens</span> :
            <span>API rates unavailable</span>}
        </div>
        {m.peer && m.result &&
          <Link href={comparison([m.id, m.peer.id], m.result.test)} prefetch={false}>Compare with {m.peer.name} →</Link>}
      </div>
    ))}
    {common && <Link href={comparison(models.map(m => m.id), first.test)} prefetch={false}>
      Compare {models.length} models on {first.label} →
    </Link>}
  </aside></PhoneDetails>;
}
