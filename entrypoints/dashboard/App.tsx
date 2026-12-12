import { useCallback, useEffect, useState } from 'react';
import { send, useData, type DashboardState } from '../../src/ui/api';
import { Blocklists, Exceptions, Focus, MySites, Overview, Progress, Schedules, Settings } from './pages';

const PAGES = {
  overview: ['Overview', Overview],
  blocklists: ['Blocklists', Blocklists],
  sites: ['My sites', MySites],
  focus: ['Focus', Focus],
  schedules: ['Schedules', Schedules],
  progress: ['Progress', Progress],
  exceptions: ['Exceptions', Exceptions],
  settings: ['Settings', Settings],
} as const;
type PageId = keyof typeof PAGES;

const pageFromHash = (): PageId => {
  const id = location.hash.slice(1);
  return id in PAGES ? (id as PageId) : 'overview';
};

export default function App() {
  const [page, setPage] = useState(pageFromHash);
  const { data, error, reload } = useData(
    useCallback(() => send<DashboardState>({ action: 'getState' }), []),
  );

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const [title, Page] = PAGES[page];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6 md:flex-row">
      <nav aria-label="Dashboard" className="md:w-44">
        <div className="mb-4 font-bold tracking-[0.2em]">HOLDFLOW</div>
        <ul className="flex flex-wrap gap-1 md:flex-col">
          {Object.entries(PAGES).map(([id, [name]]) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={id === page ? 'page' : undefined}
                className={`block rounded-lg px-3 py-1.5 ${id === page ? 'bg-accent text-white' : 'text-muted'}`}
              >
                {name}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-w-0 flex-1 space-y-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {error && <p role="alert" className="text-danger">Could not reach your settings. Restart Firefox and try again.</p>}
        {!data && !error && <p className="text-muted">Loading…</p>}
        {data?.locked && (
          <p role="status" className="rounded-xl border border-line p-3 text-muted">
            Strict focus session running: unblocking is locked until it ends.
          </p>
        )}
        {data && <Page state={data} reload={reload} />}
      </main>
    </div>
  );
}
