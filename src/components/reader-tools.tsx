'use client';

import { useEffect, useRef, useState } from 'react';
import { PhoneDetails } from './reading-layout';
import Link from 'next/link';
import type { TimelineStoryDisplay as Story } from '@/lib/timeline';
import { articleHost, attribution, publisherName } from '@/lib/publisher';
import { earlierStory, toggle } from '@/lib/reader';
import { resolveCardSummary } from '@/lib/overview';
import type { ReaderStore } from './reader-state';
import './reader.css';

export function Sources({story, earlier}:{story:Story; earlier?: Story}) {
  const links = (story.reports ?? []).filter(r => r.url !== story.sourceUrl && articleHost(r.url))
    .map(r => ({...r, name: publisherName(r.name, r.url)}));
  if (earlier && !links.some(link => link.url === earlier.sourceUrl)) {
    links.unshift({ name: publisherName(earlier.source, earlier.sourceUrl) + ' · ' + earlier.date, url: earlier.sourceUrl, title: earlier.title });
  }
  if (!links.length) return null;
  return <details className="nb-reader"><summary>More coverage ({links.length})</summary>
    {links.map(r=><a className="nb-report" href={r.url} key={r.url} target="_blank" rel="noopener noreferrer">{r.name} · {r.title} ↗</a>)}
  </details>;
}

export function Briefing({stories}:{stories:Story[]}) {
  const words = stories.map(s=>[s.title,resolveCardSummary(s),s.whyItMatters].filter(Boolean).join(' ')).join(' ').split(/\s+/).length;
  return <details className="nb-brief-index">
    <summary>{stories.length} {stories.length === 1 ? 'story' : 'stories'} · {Math.max(1,Math.ceil(words/220))} min read</summary>
    <nav aria-label="Jump to a highlight">
      {stories.map((story,i)=><a key={story.slug} href={'#brief-'+i}>{i+1}. {story.title}</a>)}
    </nav>
  </details>;
}

export function Context({story, archive}:{story:Story; archive:Story[]}) {
  const earlier = archive.find(other => earlierStory(story, other) && articleHost(other.sourceUrl));
  const why = resolveCardSummary({title: story.title, summary: story.whyItMatters});
  return <div className="nb-reader">
    <span>{attribution(story.title, story.sourceUrl)}</span>
    {why && ![story.title,resolveCardSummary(story)].some(t=>t?.toLowerCase().includes(why.toLowerCase())) &&
      <PhoneDetails title="Why it matters"><p><strong className="context-label">Why it matters · </strong>{why}</p></PhoneDetails>}
    <Sources story={story} earlier={earlier}/>
  </div>;
}

export function ModelInterests({store}:{store:ReaderStore}) {
  const [catalogue,setCatalogue]=useState<{id:string;name:string}[]>([]);
  const [error,setError]=useState(false);
  const {state,change}=store;
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/benchmarks',{signal:controller.signal}).then(r=>r.json()).then(data=>{
      if(!Array.isArray(data.models)) throw new Error();
      setCatalogue(data.models.map((m:{id:string;name:string})=>({id:m.id,name:m.name})));
    }).catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[]);
  return <div className="nb-reader nb-tools">
    <label>Follow a model on this device
      <select value="" onChange={e=>{if(e.target.value) change({models:toggle(state.models,e.target.value)})}}>
        <option value="">{error?'Catalogue unavailable':'Choose a model'}</option>
        {catalogue.filter(m=>!state.models.includes(m.id)).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>
    {state.models.map(id=><button key={id} onClick={()=>change({models:toggle(state.models,id)})}>Unfollow {catalogue.find(m=>m.id===id)?.name ?? id}</button>)}
  </div>;
}

export function FeedTools({store,unread,setUnread,personal,stories,previous}:{store:ReaderStore;unread:boolean;setUnread:(v:boolean)=>void;personal:boolean;stories:Story[];previous:string[]}) {
  const {state,change}=store;
  return <div className="nb-reader nb-tools">
    <button aria-pressed={state.compact} onClick={()=>change({compact:!state.compact})}>Compact view</button>
    <button aria-pressed={unread} onClick={()=>setUnread(!unread)}>Unread only</button>
    {personal && previous.length>0 && <span>{stories.filter(s=>!previous.includes(s.slug)&&s.date>=previous[0]).length} new since your last visit</span>}
    {personal && state.hidden.length>0 && <button onClick={()=>change({hidden:[]})}>Restore hidden ({state.hidden.length})</button>}
    <Link className="reader-calendar" href="/events">AI calendar →</Link>
    {store.temporary && <span role="status">Browser storage unavailable. Changes last until reload.</span>}
  </div>;
}

export function useVisits(active:boolean,clientId:string,stories:Story[],store:ReaderStore) {
  const [previous,setPrevious]=useState<{clientId:string;slugs:string[]}>({clientId:'',slugs:[]});
  const visited=useRef('');
  const {state,change}=store;
  useEffect(()=>{
    if(!active){visited.current='';return}
    if(!clientId || !stories.length || visited.current===clientId)return;
    const id=setTimeout(()=>{
      visited.current=clientId;
      setPrevious({clientId,slugs:state.visited});
      change({visited:[stories[0].date,...stories.slice(0,200).map(s=>s.slug)]});
    },50);
    return ()=>clearTimeout(id);
  },[clientId,stories,active,state.visited,change]);
  return previous.clientId===clientId?previous.slugs:[];
}

export function StoryControls({story,store,reasons,fresh}:{story:Story;store:ReaderStore;reasons?:string[];fresh:boolean}) {
  const {state,change}=store;
  return <div className="nb-reader">
    <span>{attribution(story.title, story.sourceUrl)}</span>
    {reasons && <p>{fresh && <strong>New · </strong>}{reasons.length?'Matched '+reasons.join(' · '):'All stories until you choose interests'}</p>}
    <div className="nb-tools">
      <button aria-pressed={state.read.includes(story.slug)} onClick={()=>change({read:toggle(state.read,story.slug).slice(0,3000)})}>{state.read.includes(story.slug)?'Read · Mark unread':'Mark read'}</button>
      {reasons && <button onClick={()=>change({hidden:toggle(state.hidden,story.slug)})}>Not interested</button>}
    </div>
    <Sources story={story}/>
  </div>;
}

export function useResume(active:boolean,clientId:string,stories:Story[],visible:number,expand:(n:number)=>void,more:boolean) {
  const key='neubench.resume.'+clientId;
  const restored=useRef('');
  useEffect(()=>{
    if(!active){restored.current='';return}
    if(!clientId || !stories.length || restored.current===key)return;
    let slug='';
    try {slug=sessionStorage.getItem(key) || ''} catch {return}
    const index=stories.findIndex(s=>s.slug===slug);
    if(slug && more)return;
    if(index>=visible){expand(index+10);return}
    restored.current=key;
    if(index>0) document.getElementById('feed-'+slug)?.scrollIntoView({block:'start',behavior:'instant'});
  },[active,clientId,key,stories,visible,expand,more]);
  useEffect(()=>{
    if(!active || !clientId)return;
    let timer=0;
    const save=()=>{
      if(restored.current!==key)return;
      const offset = window.matchMedia("(max-width: 760px)").matches ? 32 : 225;
      const first=Array.from(document.querySelectorAll<HTMLElement>('[data-feed-slug]')).find(el=>el.getBoundingClientRect().bottom>offset);
      if(first)try{sessionStorage.setItem(key,first.dataset.feedSlug || '')}catch{}
    };
    const scroll=()=>{clearTimeout(timer);timer=window.setTimeout(save,160)};
    window.addEventListener('scroll',scroll);window.addEventListener('pagehide',save);
    return ()=>{clearTimeout(timer);window.removeEventListener('scroll',scroll);window.removeEventListener('pagehide',save)};
  },[active,clientId,key]);
}
