'use client';

import { useEffect, useState } from 'react';
import type { TimelineStoryDisplay as Story } from '@/lib/timeline';
import { toggle } from '@/lib/reader';
import { scoreDigestStory } from '@/lib/digest-priority';
import type { ReaderStore } from './reader-state';
import './reader.css';

export function exportLibrary(stories:Story[],store:ReaderStore) {
  const rows=stories.map(s=>({title:s.title,source:s.source,url:s.sourceUrl,date:s.date,topic:s.topic,
    summary:s.summary, ...store.state.entries[s.slug]}));
  const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='neubench-saved.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function LibraryEntry({store,story}:{store:ReaderStore;story:Story}) {
  const {state,change}=store;
  const entry=state.entries[story.slug] ?? {};
  const update=(patch:typeof entry)=>change({entries:{...state.entries,[story.slug]:{...entry,...patch}}});
  return <div className="nb-reader">
    <div className="nb-tools">
      <button aria-pressed={!!entry.done} onClick={()=>update({done:!entry.done})}>{entry.done?'Completed · Move to read later':'Read later · Mark complete'}</button>
      <button aria-pressed={state.topics.includes(story.topic)} onClick={()=>change({topics:toggle(state.topics,story.topic)})}>
        {state.topics.includes(story.topic)?'Stop updates for ':'Get updates for '}{story.topic}
      </button>
    </div>
    <details>
      <summary>{entry.collection || 'Add to collection'} · {entry.note?'Edit note':'Add note'}</summary>
      <label>Collection<input maxLength={60} list="nb-collections" value={entry.collection ?? ''} placeholder="Choose or create a collection" onChange={e=>update({collection:e.target.value})}/></label>
      <label>Note on this device<textarea maxLength={3000} rows={3} value={entry.note ?? ''} onChange={e=>update({note:e.target.value})}/></label>
    </details>
  </div>;
}

export function LibraryUpdates({store,stories}:{store:ReaderStore;stories:Story[]}) {
  const {state,change}=store;
  const [recent,setRecent]=useState<Story[]|null>(null);
  const [error,setError]=useState(false);
  const watched=state.topics.length>0;
  useEffect(()=>{
    if(!watched)return;
    const controller=new AbortController();
    const refresh=async()=>{
      try{
        const r=await fetch('/api/stories?window=30',{signal:controller.signal});
        if(!r.ok)throw new Error();
        const data=await r.json();
        if(!Array.isArray(data.stories))throw new Error();
        setRecent(data.stories);
        setError(false);
      }catch{if(!controller.signal.aborted)setError(true)}
    };
    void refresh();
    window.addEventListener('focus',refresh);
    return ()=>{controller.abort();window.removeEventListener('focus',refresh)};
  },[watched]);
  if(!watched)return null;
  const alerts=recent?.filter(s=>state.topics.includes(s.topic) && !state.acknowledged.includes(s.slug) &&
    !stories.some(saved=>saved.slug===s.slug) && scoreDigestStory(s)>=40 &&
    stories.some(saved=>saved.topic===s.topic && saved.date<s.date)).slice(0,5) ?? [];
  return <section className="nb-reader nb-brief">
    <strong>Topic updates · {state.topics.join(', ')}</strong>
    <p>{error?'Updates unavailable. Reopen this tab to retry.':!recent?'Checking for updates…':!alerts.length?'No new major stories after your saved articles.':'Newer stories in your saved topics'}</p>
    {alerts.map(s=><a className="nb-report" key={s.slug} href={s.sourceUrl} target="_blank" rel="noopener noreferrer">{s.date} · {s.title} ↗</a>)}
    <div className="nb-tools">
      {!!alerts.length && <button onClick={()=>change({acknowledged:[...alerts.map(s=>s.slug),...state.acknowledged].slice(0,500)})}>Mark updates seen</button>}
      <button onClick={()=>change({topics:[]})}>Stop all topic updates</button>
    </div>
  </section>;
}
