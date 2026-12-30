'use client';

import { useEffect, useMemo, useState } from 'react';
import { PhoneDetails, ReadingSummary } from './reading-layout';
import { articleHost, attribution } from '@/lib/publisher';
import Link from 'next/link';
import { useReader } from './reader-state';
import { LibraryEntry, LibraryUpdates, exportLibrary } from './library-tools';
import { StoryModels } from './benchmarks/story-models';
import { Bookmark, Search, ArrowRight } from 'lucide-react';
import { BookmarkButton, ShareButton, UpvoteButton, useBookmarks } from '@/components/story-actions';
import { useAuth } from '@/lib/auth/store';
import type { TimelineStoryDisplay } from '@/lib/timeline';
import { NeubenchLoadingLogo } from '@/components/loading';
import { cleanTitleEditorial } from '@/lib/editorial-overview';
import { loadLibrary } from '@/lib/saved-library';
import { resolveCardSummary } from '@/lib/overview';

interface SavedStoriesResult {
  key: string;
  stories: TimelineStoryDisplay[];
  error: string | null;
}

const EMPTY_STORIES: TimelineStoryDisplay[] = [];

export function SavedStoriesView() {
  const { bookmarks, sync, retry } = useBookmarks();
  const { status: authStatus, clientId, openAuth } = useAuth();
  const reader=useReader(clientId);
  const {entries}=reader.state;
  const [collection,setCollection]=useState('');
  const [status,setStatus]=useState('');
  const [visible, setVisible] = useState(30);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCompany, setSelectedCompany] = useState('all');
  const [selectedTopic, setSelectedTopic] = useState('all');
  const [retryCount, setRetryCount] = useState(0);
  const [result, setResult] = useState<SavedStoriesResult | null>(null);
  const slugsKey = useMemo(() => JSON.stringify([...bookmarks].sort()), [bookmarks]);
  const requestKey = JSON.stringify([clientId, slugsKey, retryCount]);

  useEffect(() => {
    if (slugsKey === '[]') return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadLibrary<TimelineStoryDisplay>(JSON.parse(slugsKey), async slugs => {
      const response = await fetch('/api/stories/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slugs }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      });
      if (!response.ok) throw new Error();
      return (await response.json()).stories;
    }).then(stories => {
      if (!signal.aborted) setResult({ key: requestKey, stories, error: null });
    }).catch(() => {
      if (!signal.aborted) setResult({
        key: requestKey, stories: [],
        error: 'We couldn’t load the full list. Your bookmarks are unchanged.',
      });
    });
    return () => controller.abort();
  }, [requestKey, slugsKey]);

  const currentResult = result?.key === requestKey ? result : null;
  const isLoading = authStatus === 'loading' || (sync === 'loading' && !bookmarks.size) ||
    (bookmarks.size > 0 && !currentResult);
  const stories = currentResult?.stories ?? EMPTY_STORIES;
  const missing = currentResult && !currentResult.error ? bookmarks.size - stories.length : 0;
  const filtered = Boolean(collection || status || searchQuery.trim() || selectedCompany !== 'all' || selectedTopic !== 'all');
  const savedStories = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return stories.filter((story) => {
      const entry=entries[story.slug];
      if(collection && entry?.collection?.trim()!==collection)return false;
      if(status && Boolean(entry?.done)!==(status==='done'))return false;
      if (!bookmarks.has(story.slug)) return false;
      if (selectedCompany !== 'all' && story.company?.toLowerCase() !== selectedCompany.toLowerCase()) {
        return false;
      }
      if (selectedTopic !== 'all' && story.topic?.toLowerCase() !== selectedTopic.toLowerCase()) {
        return false;
      }
      return (
        !query || entry?.note?.toLowerCase().includes(query) || entry?.collection?.toLowerCase().includes(query) ||
        story.title.toLowerCase().includes(query) ||
        story.summary.toLowerCase().includes(query) ||
        story.deck?.toLowerCase().includes(query) ||
        story.company?.toLowerCase().includes(query)
      );
    });
  }, [bookmarks, searchQuery, selectedCompany, selectedTopic, stories, entries, collection, status]);

  const companies = useMemo(
    () => [...new Set(stories.map((story) => story.company).filter((company): company is string => Boolean(company)))].sort(),
    [stories],
  );
  const topics = useMemo(
    () => [...new Set(stories.map((story) => story.topic).filter((topic): topic is NonNullable<typeof topic> => topic != null))].sort(),
    [stories],
  );

  const collections=[...new Set(stories.map(s=>entries[s.slug]?.collection?.trim()).filter((name):name is string=>!!name))].sort();
  const clearFilters = () => {
    setCollection('');
    setStatus('');
    setSearchQuery('');
    setSelectedCompany('all');
    setSelectedTopic('all');
    setVisible(30);
  };

  return (
    <main className="ex-body saved-stories-page">
      <div>
        <header className="library-heading">
          <Bookmark size={22} aria-hidden="true" />
          <div>
            <h1>Saved stories</h1>
            <span role="status">
              {authStatus === 'loading' ? 'Loading…' : sync === 'loading' ? 'Checking your saved stories…'
                : sync === 'failed' ? 'Sync failed. Your local list may be out of date.'
                : bookmarks.size + ' saved' + (authStatus === 'guest' ? ' on this device' : ' to your account')}
            </span>
          </div>
          {authStatus === 'guest' && <button type="button" onClick={openAuth}>Sign in to sync</button>}
          {authStatus === 'signed-in' && (
            <button type="button" disabled={sync === 'loading'} onClick={() => {
              void retry();
              setRetryCount(n => n + 1);
            }}>{sync === 'failed' ? 'Retry sync' : 'Refresh'}</button>
          )}
        </header>
        {missing > 0 && <p className="library-note" role="status">
          {missing} saved {missing === 1 ? 'story is' : 'stories are'} unavailable right now. We’ve kept your bookmarks.
        </p>}

        <LibraryUpdates store={reader} stories={stories}/>
        {stories.length>0 && <PhoneDetails title="Collections, status and export"><section className="nb-reader">
          <div className="nb-tools">
            <select aria-label="Collection filter" value={collection} onChange={e=>setCollection(e.target.value)}>
              <option value="">All collections</option>
              {collections.map(name=><option key={name}>{name}</option>)}
            </select>
            <datalist id="nb-collections">{collections.map(name=><option key={name} value={name}/>)}</datalist>
            <select aria-label="Reading status" value={status} onChange={e=>setStatus(e.target.value)}>
              <option value="">All reading statuses</option><option value="later">Read later</option><option value="done">Completed</option>
            </select>
            <button disabled={!savedStories.length} onClick={()=>exportLibrary(savedStories,reader)}>Export {savedStories.length} with notes (JSON)</button>
          </div>
          <p>{reader.temporary?'Storage blocked. Changes last until reload.':'Notes, collections, reading status and topic updates stay in this browser. Updates appear here when you visit.'}</p>
        </section></PhoneDetails>}
        {stories.length > 0 && <div className="saved-stories-filters">
          <label className="saved-search-control">
            <Search size={14} className="ex-search-icon" />
            <input
              type="search"
              aria-label="Search saved stories"
              placeholder="Search saved stories..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              maxLength={200}
            />
          </label>
          <select
            value={selectedCompany}
            onChange={(event) => setSelectedCompany(event.target.value)}
            className="ex-filter-dropdown"
            aria-label="Filter saved stories by company"
          >
            <option value="all">All Companies</option>
            {companies.map((company) => <option key={company} value={company}>{company}</option>)}
          </select>
          <select
            value={selectedTopic}
            onChange={(event) => setSelectedTopic(event.target.value)}
            className="ex-filter-dropdown"
            aria-label="Filter saved stories by topic"
          >
            <option value="all">All Topics</option>
            {topics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}
          </select>
        </div>}

        {filtered && !isLoading && !currentResult?.error && (
          <div className="library-filter-status">
            <span role="status">{savedStories.length} of {stories.length} available stories</span>
            <button type="button" onClick={clearFilters}>Clear filters</button>
          </div>
        )}
        {isLoading ? (
          <div aria-busy="true">
            <NeubenchLoadingLogo variant="panel" size={44} label="Loading saved stories…" />
          </div>
        ) : currentResult?.error ? (
          <div className="ex-empty" role="alert" style={{ margin: '40px auto' }}>
            <h2>Saved stories could not be loaded</h2>
            <p>{currentResult.error}</p>
            <button type="button" className="ex-btn-primary" onClick={() => setRetryCount((count) => count + 1)}>
              Try again
            </button>
          </div>
        ) : savedStories.length === 0 ? (
          <div className="ex-empty" style={{ margin: '40px auto' }}>
            <h2>{filtered ? 'No matching stories' : sync === 'failed' ? 'Couldn’t refresh your library'
              : missing ? 'No articles available right now' : 'Save a story to read later'}</h2>
            <p>{filtered ? 'Try a different search or clear the filters.'
              : sync === 'failed' ? 'Check your connection and retry sync.'
              : missing ? 'Try refreshing later.' : 'Choose Save on any article to add it here.'}</p>
            <Link href="/latest" className="ex-btn-primary">Browse latest news</Link>
          </div>
        ) : (
          <div className="ex-timeline-panels-list" aria-label="Saved AI Dispatches">
            {savedStories.slice(0, visible).map((story, index) => {
              const cleanTitle = cleanTitleEditorial(story.title);
              const direct = articleHost(story.sourceUrl);
              const cleanSummary = resolveCardSummary(story);

              return (
              <article key={story.id || story.slug} className="ex-timeline-panel-item">
                <div className="ex-timeline-rail">
                  <time className="ex-timeline-date-badge" dateTime={story.date}>
                    <span className="ex-timeline-date-day">{story.day}</span>
                    <span className="ex-timeline-date-month">{story.month}</span>
                    <span className="ex-timeline-date-year">{story.year}</span>
                  </time>
                  {index < savedStories.length - 1 && <span className="ex-timeline-rail-line" />}
                </div>
                <div className="ex-panel-card">
                  <div className="ex-panel-meta-row">
                    <span className={`ex-tag ex-tag-topic ex-topic-${story.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
                      <span className="ex-tag-dot" />
                      {story.topic}
                    </span>
                    {story.company && <span className="ex-tag ex-tag-entity">{story.company}</span>}
                  </div>
                  <h2 className="ex-panel-title">
                    {direct ? (
                      <a href={story.sourceUrl} target="_blank" rel="noopener noreferrer">
                        {cleanTitle}
                      </a>
                    ) : (
                      <span>{cleanTitle}</span>
                    )}
                  </h2>
                  <ReadingSummary text={cleanSummary}/>
                  <div className="nb-reader">{attribution(story.title, story.sourceUrl)}</div>
                  <PhoneDetails title={entries[story.slug]?.collection || "Notes and reading status"}><LibraryEntry store={reader} story={story}/></PhoneDetails>
                  <StoryModels models={story.relatedModels} />
                  <div className="ex-panel-footer">
                    <div className="ex-panel-footer-links">
                      {direct && (
                        <a
                          href={story.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ex-panel-read-link"
                        >
                        <span>Read original</span>
                        <ArrowRight size={13} />
                        </a>
                      )}
                    </div>
                    <div className="ex-panel-actions">
                      <UpvoteButton slug={story.slug} baseCount={story.upvoteCount ?? 0} />
                      <BookmarkButton slug={story.slug} />
                      {direct && <ShareButton title={story.title} slug={story.slug} topic={story.topic} sourceUrl={story.sourceUrl} />}
                    </div>
                  </div>
                </div>
              </article>
                );
              })}
          </div>
        )}
        {visible < savedStories.length && (
          <button type="button" className="ex-btn-primary library-more" onClick={() => setVisible(n => n + 30)}>
            Show more ({savedStories.length - visible} remaining)
          </button>
        )}
      </div>
    </main>
  );
}
