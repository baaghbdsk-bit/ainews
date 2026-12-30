'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { sentences } from '@/lib/overview';

const query = '(max-width: 760px)';
function subscribe(change: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}
export function usePhone() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

export function PhoneDetails({ title, children }: { title: string; children: ReactNode }) {
  const phone = usePhone();
  if (!phone) return <>{children}</>;
  return <details className="reading-details"><summary>{title}</summary>{children}</details>;
}

export function ReadingSummary({text}: {text: string}) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return null;
  const lines = sentences(text);
  let cut = lines.length;
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    count += lines[i].split(/\s+/).length;
    if (i >= 1 && count >= 52 && lines.slice(i + 1).join(' ').length >= 95) {
      cut = i + 1;
      break;
    }
  }
  return <div className="reading-summary">
    <p className="ex-panel-summary">{lines.slice(0,cut).join(' ')}
      {cut < lines.length && <span className={expanded ? 'reading-continuation' : 'reading-rest'}> {lines.slice(cut).join(' ')}</span>}
    </p>
    {cut < lines.length && <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded ? 'Show less' : 'Read more'}
    </button>}
  </div>;
}
