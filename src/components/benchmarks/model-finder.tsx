'use client';

import { PhoneDetails } from '../reading-layout';
import Link from 'next/link';

import { useState } from 'react';
import { AI_MODELS_DATA, BENCHMARK_DEFINITIONS, PREVIOUS_SNAPSHOT } from '@/lib/benchmarks/data';
import { monthlyCost, shortlist } from '@/lib/benchmarks/finder';
import './model-finder.css';

const tasks = [
  ['swe-bench-pro', 'Coding'], ['aa-intelligence', 'General use'], ['terminal-bench', 'Terminal tasks'],
  ['frontiermath', 'Math'], ['gpqa-diamond', 'Science'], ['arc-agi', 'Reasoning'],
  ['hle', 'Expert questions'], ['aa-coding-agent', 'Coding agents'], ['design-arena', 'Design'],
];
const priced = AI_MODELS_DATA.filter(m => monthlyCost(m, 1, 1) !== null)
  .sort((a,b) => a.name.localeCompare(b.name, 'en'));
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 4});
const usd = (n: number) => n > 0 && n < 0.0001 ? '<$0.0001' : money.format(n);
const storageKey = 'neubench.comparison.v1';

export function ModelFinder({ selected, tests, view, compare }: {
  view: string;
  selected: string[]; tests: string[]; compare: (ids: string[], tests: string[]) => void;
}) {
  const [test, setTest] = useState('swe-bench-pro');
  const [input, setInput] = useState('1');
  const [output, setOutput] = useState('0.25');
  const [budget, setBudget] = useState('');
  const [baseline, setBaseline] = useState('');
  const [open, setOpen] = useState(false);
  const [gains, setGains] = useState(false);
  const [notice, setNotice] = useState('');
  const definition = BENCHMARK_DEFINITIONS[test];
  const base = priced.find(m => m.id === baseline);
  const valid = input !== '' && output !== '' && +input >= 0 && +output >= 0 &&
    +input + +output > 0 && +budget >= 0 && Number.isFinite(+budget);
  const current = base && valid ? monthlyCost(base, +input, +output) : null;
  const results = valid ? shortlist(AI_MODELS_DATA, test, PREVIOUS_SNAPSHOT.scores,
    { input: +input, output: +output, budget: budget === '' ? null : +budget, open, gains }) : [];
  const rows = results.slice(0, 5);

  const [manual, setManual] = useState('');
  async function copyComparison() {
    const url = new URL('/benchmarks', window.location.origin);
    url.searchParams.set('models', selected.join(','));
    url.searchParams.set('tests', tests.join(','));
    url.searchParams.set('view', view);
    try {
      await navigator.clipboard.writeText(url.href);
      setManual('');
      setNotice('Link copied. It includes the models, tests and view. Your budget stays private.');
    } catch {
      setManual(url.href);
      setNotice('Select and copy the link below.');
    }
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ selected, tests }));
      setNotice('Saved the models and tests shown below on this browser.');
    } catch { setNotice('Browser storage is unavailable.'); }
  }

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (!Array.isArray(saved?.selected) || !Array.isArray(saved?.tests)) {
        setNotice('No comparison saved in this browser yet.');
        return;
      }
      const ids = AI_MODELS_DATA.filter(m => saved.selected.includes(m.id) && Object.keys(m.benchmarks).length).map(m => m.id).slice(0,5);
      const keys = Object.keys(BENCHMARK_DEFINITIONS).filter(k => saved.tests.includes(k));
      if (!ids.length || !keys.length) return setNotice('The saved comparison is unavailable in this catalogue.');
      compare(ids, keys);
      setNotice(ids.length === saved.selected.length && keys.length === saved.tests.length
        ? 'Saved comparison restored with current scores.' : 'Restored the models and tests still available.');
    } catch { setNotice('Could not read your saved comparison.'); }
  }

  return <section className="model-finder-panel" aria-label="Model finder">
    <details>
      <summary>Find a model by task and budget</summary>
      <div className="model-finder-fields">
        <label>Task and test<select value={test} onChange={e => setTest(e.target.value)}>
          {tasks.map(([key, label]) => <option key={key} value={key}>{label} · {BENCHMARK_DEFINITIONS[key].shortName}</option>)}
        </select></label>
        <label>Monthly input (M tokens)<input type="number" min="0" step="any" value={input} onChange={e => setInput(e.target.value)} /></label>
        <label>Monthly output (M tokens)<input type="number" min="0" step="any" value={output} onChange={e => setOutput(e.target.value)} /></label>
        <label>Monthly limit (USD)<input type="number" min="0" step="any" placeholder="No limit" value={budget} onChange={e => setBudget(e.target.value)} /></label>
        <label>Current model<select value={baseline} onChange={e => setBaseline(e.target.value)}>
          <option value="">Choose to see savings</option>
          {priced.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
      </div>
      <div className="model-finder-actions">
        <label><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /> Open weights only</label>
        {PREVIOUS_SNAPSHOT.date && <label><input type="checkbox" checked={gains} onChange={e => setGains(e.target.checked)} /> Largest score increases</label>}
      </div>
      <p>{definition.name} · {definition.whatItMeasures}</p>
      <p role="status">{!valid ? 'Enter nonnegative values with at least one token volume above zero.' :
        !rows.length ? 'No reported results match. Try another test or relax the filters.' :
        'Showing ' + rows.length + ' of ' + results.length + ' matches, ranked by ' + (gains ? 'score increase' : 'score') + ' with lower cost first for ties.'}
        {current !== null && ' Current estimate ' + usd(current) + '/month.'}</p>
      {rows.map(({model, result, cost, delta}) => {
        const difference = current !== null && cost !== null ? +(current - cost).toFixed(8) : null;
        return <div className="model-finder-row" key={model.id}>
          <Link href={'/models/' + model.id}>{model.name}</Link>
          <a href={result.sourceUrl} target="_blank" rel="noopener noreferrer" title="Score source">{result.displayValue} ↗</a>
          <span>{delta === null ? 'No prior match' : delta === 0 ? 'Unchanged' :
            (delta > 0 ? '+' : '') + delta + (definition.unit === '%' ? ' pp' : ' ' + definition.unit)}</span>
          <span>{cost === null ? 'Price unknown' : usd(cost) + '/mo'}</span>
          <span>{difference === null ? '' : difference === 0 ? 'Same cost' : difference > 0 ? 'Save ' + usd(difference) : usd(-difference) + ' more'}</span>
        </div>;
      })}
      {rows.length > 0 && <button className="model-finder-apply" onClick={() => {
        compare(rows.map(r => r.model.id), [test]);
        setNotice('Comparison updated below.');
      }}>Show {rows.length} {rows.length === 1 ? 'model' : 'models'} in comparison</button>}
      <p>1M means one million tokens. Estimates use listed API rates for the same workload and exclude caching, discounts and hosting your own model.</p>
      {PREVIOUS_SNAPSHOT.date && <p>Changes compare {PREVIOUS_SNAPSHOT.date} with {AI_MODELS_DATA[0].lastAuditedDate} for matching sources and tests. A revised score can reflect a retest. “pp” means percentage points.</p>}
    </details>
    <PhoneDetails title="Save or share this comparison">
    <div className="model-finder-actions">
      <button onClick={copyComparison}>Copy comparison link</button>
      <button onClick={save}>Save comparison</button>
      <button onClick={restore}>Restore saved</button>
      <span role="status">{notice || 'One saved comparison per browser. Saving replaces it.'}</span>
    </div>
    {manual && <input className="model-finder-manual" aria-label="Comparison link" readOnly value={manual} onFocus={e => e.target.select()} />}
    </PhoneDetails>
  </section>;
}
