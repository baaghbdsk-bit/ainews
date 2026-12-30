'use client';

import { useState } from 'react';
import { monthlyCost } from '@/lib/benchmarks/finder';
import type { ModelPricing } from '@/lib/benchmarks/types';
import './models.css';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });

export function Price({ pricing }: { pricing: ModelPricing }) {
  const [input, setInput] = useState('1');
  const [output, setOutput] = useState('0.25');
  const total = input && output ? monthlyCost({ pricing }, +input, +output) : null;
  const rate = (value: ModelPricing['inputPerMillion']) => typeof value === 'number' ? usd.format(value) : 'Unavailable';
  return <section>
    <h2>Monthly API cost</h2>
    <p>Per million tokens · {rate(pricing.inputPerMillion)} input · {rate(pricing.outputPerMillion)} output</p>
    {monthlyCost({ pricing }, 1, 1) === null ? <p>Both rates are needed for an estimate.</p> : <>
      <div className="model-profile-fields">
        <label>Input (millions)<input type="number" min="0" step="any" value={input} onChange={e => setInput(e.target.value)} /></label>
        <label>Output (millions)<input type="number" min="0" step="any" value={output} onChange={e => setOutput(e.target.value)} /></label>
        <output>{total === null ? 'Check volumes' : total > 0 && total < 0.0001 ? '<$0.0001' : usd.format(total)}</output>
      </div>
      <p>Listed rates exclude discounts, caching and self-hosting costs.</p>
    </>}
  </section>;
}
