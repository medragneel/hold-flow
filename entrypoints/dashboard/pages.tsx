import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, Countdown, Row, inputClass } from '../../src/components/ui';
import { prettyPattern } from '../../src/core/patterns';
import { MAX_IMPORT_CHARS, type Message } from '../../src/services/messages';
import { send, type DashboardState, type ReplyWith } from '../../src/ui/api';

interface Props {
  state: DashboardState;
  reload: () => void;
}

/** Sends a message, then refreshes the screen. */
const useAction = (reload: () => void) => async (msg: Message) => {
  await send(msg);
  reload();
};

const Notice = ({ text }: { text: string }) => (
  <p role="status" className="mt-2 text-xs text-muted empty:hidden">{text}</p>
);

export function Overview({ state, reload }: Props) {
  const act = useAction(reload);
  const on = state.categoryList.filter((c) => state.categories[c.id]);
  const stats = [
    ['Blocked attempts', state.blockCount],
    ['Categories on', on.length],
    ['Your sites', state.sites.length],
    ['Exceptions', state.allowlist.filter((e) => e.active).length],
  ] as const;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <Card key={label}>
            <div className="text-2xl font-semibold">{value}</div>
            <div className="text-xs text-muted">{label}</div>
          </Card>
        ))}
      </div>
      <Card title="Protection">
        <p className="mb-3 text-muted">
          Removing a block, turning off a category or adding an exception takes{' '}
          {state.removalDelayMinutes} minutes, then needs your confirmation.
        </p>
        <Button quiet onClick={() => act({ action: 'resetCount' })}>Reset counter</Button>
      </Card>
    </>
  );
}

function Search() {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<ReplyWith<'matches'> | null>(null);

  useEffect(() => {
    let current = true; // ignore answers to older keystrokes
    send<ReplyWith<'matches'>>({ action: 'searchDomains', query }).then(
      (r) => current && setResult(r),
      () => current && setResult(null),
    );
    return () => { current = false; };
  }, [query]);

  return (
    <Card title="Search domains">
      <input
        className={`${inputClass} w-full`}
        aria-label="Search all lists"
        placeholder="Which list holds a site? Type 2+ letters"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim().length >= 2 && result && (
        <>
          <ul className="mt-2">
            {result.matches.map((m) => (
              <Row key={`${m.list}:${m.entry}`} title={m.entry} detail={`${m.list} · ${m.enabled ? 'on' : 'off'}`} />
            ))}
          </ul>
          <Notice text={result.total ? `${result.matches.length} of ${result.total} shown` : 'No matches'} />
        </>
      )}
    </Card>
  );
}

export function Blocklists({ state, reload }: Props) {
  const act = useAction(reload);
  return (
    <>
      <Card title="Categories">
        <ul>
          {state.categoryList.map((c) => {
            const on = state.categories[c.id];
            const until = state.pendingCategories[c.id];
            const keep = () => act({ action: 'enableCategory', category: c.id });
            return (
              <Row
                key={c.id}
                title={<>{c.name} {on && <span className="text-xs text-good">On</span>}</>}
                detail={`${c.description} · ${c.count} entries · Built-in`}
              >
                {!on && <Button onClick={keep}>Turn on</Button>}
                {on && !until && (
                  <Button quiet onClick={() => act({ action: 'requestDisableCategory', category: c.id })}>Turn off</Button>
                )}
                {on && until && (
                  <>
                    <Countdown until={until} onConfirm={() => act({ action: 'disableCategory', category: c.id })} />
                    <Button quiet onClick={keep}>Keep on</Button>
                  </>
                )}
              </Row>
            );
          })}
        </ul>
      </Card>
      <Search />
    </>
  );
}

const PAGE_SIZE = 50;

export function MySites({ state, reload }: Props) {
  const act = useAction(reload);
  const [value, setValue] = useState('');
  const [filter, setFilter] = useState('');
  const [bulk, setBulk] = useState('');
  const [notice, setNotice] = useState('');
  const [importNotice, setImportNotice] = useState('');

  const matching = state.sites.filter((s) => s.pattern.toLowerCase().includes(filter.toLowerCase()));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    const res = await send<{ success: boolean; error?: string; warning?: string | null }>(
      { action: 'addPattern', pattern: value },
    ).catch(() => ({ success: false, error: 'Could not save', warning: null }));
    setNotice(res.success ? res.warning ?? '' : res.error ?? 'Could not save');
    if (res.success) setValue('');
    reload();
  };

  const importText = async (text: string) => {
    if (text.length > MAX_IMPORT_CHARS) return setImportNotice('That list is too large (limit 2 MB)');
    const res = await send<ReplyWith<'added'> & { error?: string }>({ action: 'importText', text });
    if (!res.success) return setImportNotice(res.error ?? 'Import failed');
    const first = res.errors[0];
    setImportNotice(
      `Imported ${res.added}, ${res.duplicates} already listed, ${res.invalid} skipped` +
        (first ? `. Line ${first.line}: ${first.reason}` : ''),
    );
    setBulk('');
    reload();
  };

  const exportList = () => {
    const content = `# HOLDFLOW blocklist\n${state.sites.map((s) => s.pattern).join('\n')}\n`;
    const href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = `holdflow-backup-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  return (
    <>
      <Card title="Block a site or page">
        <form onSubmit={add} className="flex gap-2">
          <input className={`${inputClass} flex-1`} aria-label="Domain or URL" placeholder="example.com or example.com/page"
            value={value} onChange={(e) => setValue(e.target.value)} />
          <Button type="submit">Block</Button>
        </form>
        <Notice text={notice} />
      </Card>

      <Card title={`Blocked by you (${state.sites.length})`}>
        {state.sites.length > 0 && (
          <input className={`${inputClass} w-full`} aria-label="Filter your sites" placeholder="Filter"
            value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        <ul className="mt-2">
          {matching.slice(0, PAGE_SIZE).map(({ pattern }) => {
            const pending = state.pending[pattern];
            return (
              <Row key={pattern} title={prettyPattern(pattern)}>
                {pending ? (
                  <>
                    <Countdown until={pending.unlocksAt} onConfirm={() => act({ action: 'removePattern', pattern })} />
                    <Button quiet onClick={() => act({ action: 'cancelRemoval', pattern })}>Keep blocked</Button>
                  </>
                ) : (
                  <Button quiet onClick={() => act({ action: 'requestRemoval', pattern })}>Remove</Button>
                )}
              </Row>
            );
          })}
        </ul>
        <Notice text={
          !state.sites.length ? 'Nothing added yet'
            : matching.length > PAGE_SIZE ? `Showing ${PAGE_SIZE} of ${matching.length}. Filter to find others.`
              : matching.length ? '' : 'No matches'
        } />
      </Card>

      <Card title="Import and export">
        <textarea className={`${inputClass} w-full`} rows={4} aria-label="List to import"
          placeholder="Domains, hosts lines or ||domain^ rules" value={bulk} onChange={(e) => setBulk(e.target.value)} />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button onClick={() => importText(bulk)}>Import text</Button>
          <label className="text-muted">
            or a file:{' '}
            <input type="file" accept=".txt,.csv,text/plain" onChange={async (e) => {
              const input = e.target;
              const file = input.files?.[0];
              if (!file) return;
              await importText(await file.text()).catch(() => setImportNotice('Import failed'));
              input.value = '';
            }} />
          </label>
          <Button quiet onClick={exportList}>Export my sites</Button>
        </div>
        <Notice text={importNotice} />
      </Card>
    </>
  );
}

export function Exceptions({ state, reload }: Props) {
  const act = useAction(reload);
  const [domain, setDomain] = useState('');
  const [subdomains, setSubdomains] = useState(false);
  const [notice, setNotice] = useState('');

  const request = async (e: FormEvent) => {
    e.preventDefault();
    if (!domain.trim()) return;
    const res = await send({ action: 'requestAllow', domain, scope: subdomains ? 'subdomains' : 'exact' })
      .catch(() => ({ success: false, error: 'Could not save' }));
    setNotice(res.success ? 'Requested. Confirm it when the timer ends.' : res.error ?? 'Could not save');
    if (res.success) setDomain('');
    reload();
  };

  return (
    <>
      <Card title="Allow a site blocked by mistake">
        <form onSubmit={request} className="flex gap-2">
          <input className={`${inputClass} flex-1`} aria-label="Domain to allow" placeholder="example.com"
            value={domain} onChange={(e) => setDomain(e.target.value)} />
          <Button type="submit">Request</Button>
        </form>
        <label className="mt-2 block text-muted">
          <input type="checkbox" checked={subdomains} onChange={(e) => setSubdomains(e.target.checked)} /> Include subdomains
        </label>
        <Notice text={notice} />
      </Card>
      <Card title="Your exceptions">
        <ul>
          {state.allowlist.map((e) => (
            <Row key={e.id} title={e.domain} detail={[
              e.scope === 'subdomains' ? 'with subdomains' : 'this domain only',
              e.conflicts.length ? `overrides ${e.conflicts.join(', ')}` : 'nothing blocks it now',
            ].join(' · ')}>
              {!e.active && <Countdown until={e.unlocksAt} onConfirm={() => act({ action: 'confirmAllow', domain: e.domain })} />}
              <Button quiet onClick={() => act({ action: 'removeAllow', domain: e.domain })}>
                {e.active ? 'Remove' : 'Cancel'}
              </Button>
            </Row>
          ))}
        </ul>
        <Notice text={state.allowlist.length ? '' : 'No exceptions'} />
      </Card>
    </>
  );
}
