'use client';

import {useEffect,useState} from 'react';
import {calendar,reminder,type AIEvent} from '@/lib/events';
import {useAuth} from '@/lib/auth/store';
import {toggle} from '@/lib/reader';
import {useReader} from '@/components/reader-state';
import '@/components/reader.css';

function download(event:AIEvent) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([reminder(event)],{type:'text/calendar;charset=utf-8'}));
  link.download=event.id+'.ics';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function display(value:string) {
  return new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeZone:'UTC',...(value.includes('T')?{timeStyle:'short'}:{})});
}
export function Agenda(){
  const {clientId}=useAuth();
  const {state,change,temporary}=useReader(clientId);
  const [kind,setKind]=useState('');
  const [following,setFollowing]=useState(false);
  const [now,setNow]=useState(0);
  useEffect(()=>{
    const update=()=>setNow(Date.now());
    const timer=setTimeout(update,0);
    window.addEventListener('focus',update);
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',update)};
  },[]);
  const events=calendar.filter(e=>(!kind||e.kind===kind)&&(!following||state.events.includes(e.id)) &&
    Date.parse(e.end??e.start)+(e.start.includes('T')?60000:86400000)>now);
  return <div className="nb-reader nb-agenda">
    <h1>AI events calendar</h1>
    <p>Conference dates follow the venue’s calendar. Deadlines are shown in UTC. Check the organizer’s page for changes.</p>
    <div className="nb-tools">
      <select aria-label="Event type" value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">All events</option>
        {['Conference','Keynote','Deadline','Launch'].map(k=><option key={k} value={k}>{k==='Launch'?'Launches':k+'s'}</option>)}
      </select>
      <button aria-pressed={following} onClick={()=>setFollowing(!following)}>Following ({state.events.length})</button>
    </div>
    <p>{temporary?'Following lasts until reload.':'Following saves events in this browser.'} Import the .ics file into your calendar for a one-day reminder. Calendar settings may override it.</p>
    {!events.length && <p role="status">{following?'No followed events match this filter.':'No confirmed dates for this category yet.'}</p>}
    {events.map(e=><article key={e.id}>
      <span>{e.kind} · {display(e.start)}{e.end?' – '+display(e.end):''}{e.start.includes('T')?' UTC':''}</span>
      <h2>{e.title}</h2>
      <div className="nb-tools">
        <button aria-pressed={state.events.includes(e.id)} onClick={()=>change({events:toggle(state.events,e.id)})}>{state.events.includes(e.id)?'Unfollow':'Follow'}</button>
        <button onClick={()=>download(e)}>Add reminder (.ics)</button>
        <a href={e.source} target="_blank" rel="noopener noreferrer">Organizer ↗</a>
      </div>
    </article>)}
  </div>;
}
