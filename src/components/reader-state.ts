'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { blank, type Reader } from '@/lib/reader';

function subscribe(listener:()=>void) {
  window.addEventListener('storage', listener);
  window.addEventListener('reader-change', listener);
  return () => {
    window.removeEventListener('storage',listener);
    window.removeEventListener('reader-change',listener);
  };
}
const memory = new Map<string,string>();
function read(key:string) {
  if (memory.has(key)) return memory.get(key)!;
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function parse(value:string):Reader {
  try {
    const raw = JSON.parse(value);
    const state = {...blank};
    for (const key of ['read','hidden','models','topics','events','acknowledged','visited'] as const) {
      if (Array.isArray(raw[key])) state[key] = raw[key].filter((item:unknown)=>typeof item==='string');
    }
    if (raw.entries && typeof raw.entries === 'object') state.entries = raw.entries;
    state.compact = raw.compact === true;
    return state;
  } catch { return blank; }
}
export function useReader(clientId:string) {
  const key = 'neubench.reader.v1.' + clientId;
  const raw = useSyncExternalStore(subscribe,()=>clientId ? read(key) : '',()=> '');
  const state = useMemo(()=>parse(raw),[raw]);
  const change = useCallback((patch:Partial<Reader>)=>{
    if (!clientId) return;
    const next = JSON.stringify({...parse(read(key)),...patch});
    try { localStorage.setItem(key,next); memory.delete(key); } catch { memory.set(key,next); }
    window.dispatchEvent(new Event('reader-change'));
  },[clientId,key]);
  return { state, change, temporary:memory.has(key) };
}
export type ReaderStore = ReturnType<typeof useReader>;
