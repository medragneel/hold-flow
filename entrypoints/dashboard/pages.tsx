import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, Countdown, PrivateWindowsNotice, Row, inputClass } from '../../src/components/ui';
import { prettyPattern } from '../../src/core/patterns';
import { DELAY_OPTIONS, MAX_GOAL_LENGTH, formatDelay, type ProtectionMode } from '../../src/features/protection';
import { MAX_IMPORT_CHARS, type Message } from '../../src/services/messages';
import { isMinutes, MAX_MINUTES, MIN_MINUTES, PRESETS } from '../../src/features/focus';
import { blocklistCatalog, type CategoryId } from '../../src/features/blocklists/catalog';
import { DAY_NAMES, MAX_NAME_LENGTH, formatTime, parseTime } from '../../src/features/schedule';
import { MAX_DAILY_GOAL, MAX_WEEKLY_GOAL, RETENTION_OPTIONS } from '../../src/features/stats';
import { send, useNow, type DashboardState, type Stats, type ReplyWith } from '../../src/ui/api';

interface Props {
  state: DashboardState;
  reload: () => void;
}

/** Sends a message, then refreshes the screen. */
const useAction = (reload: () => void) => async (msg: Message) => {
  const res = await send(msg);
  reload();
  if (res && res.success === false) throw new Error(res.error ?? 'Failed, retry');
};

const clock = (ms: number) => {
  const total = Math.round(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  return `${h ? `${h}:${two(Math.floor((total % 3600) / 60))}` : Math.floor(total / 60)}:${two(total % 60)}`;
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
      <PrivateWindowsNotice />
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
          {state.protectionMode !== 'normal'
            ? `Removing a block, turning off a category or adding an exception takes ${formatDelay(state.removalDelayMinutes)}, then needs your confirmation.`
            : 'Normal mode: changes apply immediately.'}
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
                detail={[
                  c.description,
                  `${c.count.toLocaleString()} entries`,
                  c.sources.length ? `from ${c.sources.map((s) => s.name.replace(/^The Block List Project: /, 'Block List Project: ')).join(', ')}` : 'Built-in',
                  c.updatedAt ? `updated ${new Date(c.updatedAt).toLocaleDateString()}` : '',
                ].filter(Boolean).join(' · ')}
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
      <Card title="Where the lists come from">
        <ul>
          {[...new Map(state.categoryList.flatMap((c) => c.sources).map((s) => [s.name, s])).values()].map((s) => (
            <Row key={s.name} title={s.name} detail={`License: ${s.license}`} />
          ))}
        </ul>
        <Notice text={state.categoryList.some((c) => c.sources.length) ? 'Lists are bundled with the extension and update when the extension does. Nothing is downloaded while you browse.' : 'No community lists are bundled.'} />
      </Card>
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
    const done = state.protectionMode === 'normal' ? 'Added.' : 'Requested. Confirm it when the timer ends.';
    setNotice(res.success ? done : res.error ?? 'Could not save');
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

export function Settings({ state, reload }: Props) {
  const act = useAction(reload);
  const [mode, setMode] = useState<ProtectionMode>(state.protectionMode);
  const [delay, setDelay] = useState(state.removalDelayMinutes);
  const [goal, setGoal] = useState(state.goal);
  const [saved, setSaved] = useState('');
  const pending = state.pendingProtection;
  const changed = mode !== state.protectionMode || delay !== state.removalDelayMinutes;
  const describe = (m: ProtectionMode, d: number) =>
    m === 'normal' ? 'Normal mode' : `${m === 'strict' ? 'Strict' : 'Protected'} mode, ${formatDelay(d)} wait`;

  return (
    <>
      <PrivateWindowsNotice />
      <Card title="Protection">
        <p className="mb-3 text-muted">Now: {describe(state.protectionMode, state.removalDelayMinutes)}</p>
        <fieldset className="space-y-1">
          <legend className="sr-only">Protection mode</legend>
          <label className="block">
            <input type="radio" name="mode" checked={mode === 'protected'} onChange={() => setMode('protected')} />{' '}
            Protected: wait before anything is unblocked
          </label>
          <label className="block">
            <input type="radio" name="mode" checked={mode === 'normal'} onChange={() => setMode('normal')} />{' '}
            Normal: change lists freely
          </label>
          <label className="block">
            <input type="radio" name="mode" checked={mode === 'strict'} onChange={() => setMode('strict')} />{' '}
            Strict: protected, and nothing can be unblocked while a focus session runs
          </label>
        </fieldset>
        <label className="my-3 block">
          Waiting time{' '}
          <select className={inputClass} value={delay} disabled={mode === 'normal'}
            onChange={(e) => setDelay(Number(e.target.value))}>
            {DELAY_OPTIONS.map((m) => <option key={m} value={m}>{formatDelay(m)}</option>)}
          </select>
        </label>
        {state.locked && (
          <p className="text-danger">Locked until the running focus session ends.</p>
        )}
        {changed && !state.locked && (
          <Button onClick={() => act({ action: 'setProtection', mode, delayMinutes: delay })}>Apply</Button>
        )}
        {pending && (
          <ul className="mt-2">
            <Row title={describe(pending.mode, pending.delayMinutes)} detail="Weaker protection, waiting">
              <Countdown until={pending.unlocksAt} onConfirm={() => act({ action: 'confirmProtection' })} />
              <Button quiet onClick={async () => {
                await act({ action: 'cancelProtection' });
                setMode(state.protectionMode);
                setDelay(state.removalDelayMinutes);
              }}>Cancel</Button>
            </Row>
          </ul>
        )}
      </Card>
      <Card title="Your goal">
        <p className="mb-2 text-muted">Shown on the blocked page. Stays on this device.</p>
        <input className={`${inputClass} w-full`} aria-label="Your goal" maxLength={MAX_GOAL_LENGTH}
          placeholder="Finish my project by June" value={goal}
          onChange={(e) => { setGoal(e.target.value); setSaved(''); }} />
        <div className="mt-2">
          <Button onClick={async () => {
            await act({ action: 'setGoal', goal });
            setSaved('Saved');
          }}>Save goal</Button>
        </div>
        <Notice text={saved} />
      </Card>
    </>
  );
}

export function Focus({ state, reload }: Props) {
  const act = useAction(reload);
  const now = useNow();
  const [minutes, setMinutes] = useState(25);
  const [picked, setPicked] = useState<CategoryId[]>(['social', 'streaming']);
  const [notice, setNotice] = useState('');
  const focus = state.focus;

  useEffect(() => {
    if (focus && focus.endsAt !== null && now >= focus.endsAt) reload(); // time is up
  }, [now, focus, reload]);

  const left = focus ? (focus.endsAt === null ? focus.remainingMs : Math.max(0, focus.endsAt - now)) : 0;
  const names = Object.fromEntries(state.categoryList.map((c) => [c.id, c.name]));
  const toggle = (id: CategoryId) =>
    setPicked((p) => (p.includes(id) ? p.filter((c) => c !== id) : [...p, id]));

  const start = async () => {
    if (!isMinutes(minutes)) return setNotice(`Choose ${MIN_MINUTES} to ${MAX_MINUTES} whole minutes`);
    if (!picked.length) return setNotice('Choose at least one category');
    setNotice('');
    await act({ action: 'startFocus', minutes, categories: picked });
  };

  return (
    <>
      {focus ? (
        <Card title="Focus session">
          <div className="text-3xl font-semibold tabular-nums" role="timer" aria-label="Time left">
            {clock(left)}
          </div>
          <p className="mb-3 text-muted">
            {focus.paused ? 'Paused' : 'Running'} · blocking {focus.categories.join(', ')}
          </p>
          <div className="flex gap-2">
            {focus.paused
              ? <Button onClick={() => act({ action: 'resumeFocus' })}>Resume</Button>
              : <Button quiet onClick={() => act({ action: 'pauseFocus' })}>Pause</Button>}
            <Button quiet onClick={() => act({ action: 'cancelFocus' })}>End early</Button>
          </div>
          {state.locked && <p className="mt-2 text-xs text-muted">Strict mode: pause and end are locked until the time is up.</p>}
        </Card>
      ) : (
        <Card title="Start a focus session">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {PRESETS.map((m) => (
              <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}
                className={`rounded-lg border px-3 py-1.5 ${minutes === m ? 'border-accent bg-accent text-white' : 'border-line'}`}>
                {m} min
              </button>
            ))}
            <label className="text-muted">
              Custom{' '}
              <input type="number" className={`${inputClass} w-20`} min={MIN_MINUTES} max={MAX_MINUTES}
                value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
            </label>
          </div>
          <fieldset className="mb-3">
            <legend className="mb-1 text-muted">Block during the session</legend>
            {blocklistCatalog.map((c) => (
              <label key={c.id} className="mr-4 inline-block py-0.5">
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} /> {c.name}
              </label>
            ))}
          </fieldset>
          <Button onClick={start}>Start</Button>
          <Notice text={notice} />
        </Card>
      )}
      <Card title="Recent sessions">
        <ul>
          {[...state.focusHistory].reverse().slice(0, 10).map((h) => (
            <Row key={h.id} title={`${h.durationMinutes} min · ${h.status}`}
              detail={`${new Date(h.startedAt).toLocaleString()} · ${h.categories.map((c) => names[c]).join(', ')}`} />
          ))}
        </ul>
        <Notice text={state.focusHistory.length ? '' : 'No sessions yet'} />
      </Card>
    </>
  );
}

const DAY_PRESETS: [string, number[]][] = [
  ['Every day', [0, 1, 2, 3, 4, 5, 6]],
  ['Mon to Fri', [1, 2, 3, 4, 5]],
  ['Sun to Thu', [0, 1, 2, 3, 4]],
  ['Fri and Sat', [5, 6]],
  ['Sat and Sun', [6, 0]],
];

export function Schedules({ state, reload }: Props) {
  const act = useAction(reload);
  const [name, setName] = useState('');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:00');
  const [picked, setPicked] = useState<CategoryId[]>(['social']);
  const [notice, setNotice] = useState('');
  const names = Object.fromEntries(state.categoryList.map((c) => [c.id, c.name]));
  const toggleDay = (d: number) => setDays((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));
  const toggleCat = (id: CategoryId) => setPicked((p) => (p.includes(id) ? p.filter((c) => c !== id) : [...p, id]));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const s = parseTime(start);
    const t = parseTime(end);
    if (!days.length) return setNotice('Choose at least one day');
    if (s === null || t === null) return setNotice('Choose a start and end time');
    if (s === t) return setNotice('Start and end must differ');
    if (!picked.length) return setNotice('Choose at least one category');
    setNotice('');
    try {
      await act({ action: 'addSchedule', name, days, start: s, end: t, categories: picked });
      setName('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save');
    }
  };

  return (
    <>
      <Card title="New schedule">
        <form onSubmit={add} className="space-y-3">
          <input className={`${inputClass} w-full`} aria-label="Schedule name" placeholder="Name (for example, Work hours)"
            maxLength={MAX_NAME_LENGTH} value={name} onChange={(e) => setName(e.target.value)} />
          <fieldset>
            <legend className="mb-1 text-muted">Days</legend>
            <div className="mb-1 flex flex-wrap gap-1">
              {DAY_PRESETS.map(([label, d]) => (
                <button key={label} type="button" onClick={() => setDays(d)} className="rounded-lg border border-line px-2 py-0.5 text-xs">
                  {label}
                </button>
              ))}
            </div>
            {DAY_NAMES.map((n, d) => (
              <label key={n} className="mr-3 inline-block py-0.5">
                <input type="checkbox" checked={days.includes(d)} onChange={() => toggleDay(d)} /> {n}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3 text-muted">
            <label>From <input type="time" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>To <input type="time" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <p className="text-xs text-muted">An end time before the start time runs past midnight into the next day.</p>
          <fieldset>
            <legend className="mb-1 text-muted">Block during this time</legend>
            {blocklistCatalog.map((c) => (
              <label key={c.id} className="mr-4 inline-block py-0.5">
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggleCat(c.id)} /> {c.name}
              </label>
            ))}
          </fieldset>
          <Button type="submit">Add schedule</Button>
        </form>
        <Notice text={notice} />
        <p className="mt-2 text-xs text-muted">
          Times follow this computer's clock and time zone. Schedules can be added or removed but not edited, so a change can never weaken protection without the wait.
        </p>
      </Card>
      <Card title="Your schedules">
        <ul>
          {state.schedules.map((s) => (
            <Row key={s.id} title={`${s.name} · ${s.active ? 'Active now' : 'Inactive'}`}
              detail={`${s.days.map((d) => DAY_NAMES[d]).join(' ')} · ${formatTime(s.start)} to ${formatTime(s.end)} · ${s.categories.map((c) => names[c]).join(', ')}`}>
              {s.removalUnlocksAt !== null && (
                <Countdown until={s.removalUnlocksAt} onConfirm={() => act({ action: 'removeSchedule', id: s.id })} />
              )}
              {s.removalUnlocksAt === null
                ? <Button quiet onClick={() => act({ action: 'requestRemoveSchedule', id: s.id })}>Remove</Button>
                : <Button quiet onClick={() => act({ action: 'cancelRemoveSchedule', id: s.id })}>Cancel</Button>}
            </Row>
          ))}
        </ul>
        <Notice text={state.schedules.length ? '' : 'No schedules'} />
      </Card>
    </>
  );
}

const hours = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <li className="py-1">
      <div className="flex justify-between text-xs"><span>{label}</span><span className="text-muted">{text}</span></div>
      <div className="h-2 rounded bg-line" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
        <div className="h-2 rounded bg-accent" style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
      </div>
    </li>
  );
}

export function Progress({ state, reload }: Props) {
  const act = useAction(reload);
  const [stats, setStats] = useState<Stats | null>(null);
  const [retention, setRetention] = useState(state.retentionDays);
  const [daily, setDaily] = useState(state.dailyFocusGoal);
  const [weekly, setWeekly] = useState(state.weeklyFocusGoal);
  const [notice, setNotice] = useState('');
  const names = Object.fromEntries([...state.categoryList.map((c) => [c.id, c.name]), ['custom', 'Your list']]);

  useEffect(() => {
    let current = true;
    send<Stats>({ action: 'getStats' }).then((s) => current && setStats(s), () => {});
    return () => { current = false; };
  }, [state]);

  if (!stats) return <p className="text-muted">Loading…</p>;
  const maxDay = Math.max(1, ...stats.days.map((d) => d.blocked));
  const tiles = [
    ['Blocked today', stats.today.blocked],
    ['Blocked this week', stats.week.blocked],
    ['Focus time this week', hours(stats.week.focusMinutes)],
    ['Sessions completed', stats.totals.sessions],
    ['Total focus time', hours(stats.totals.focusMinutes)],
    ['Day streak', stats.streak],
  ] as const;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await act({ action: 'setStatsSettings', retentionDays: retention, dailyFocusGoal: daily, weeklyFocusGoal: weekly });
      setNotice('Saved');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save');
    }
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <Card key={label}>
            <div className="text-2xl font-semibold">{value}</div>
            <div className="text-xs text-muted">{label}</div>
          </Card>
        ))}
      </div>
      {(state.dailyFocusGoal > 0 || state.weeklyFocusGoal > 0) && (
        <Card title="Focus goals">
          <ul>
            {state.dailyFocusGoal > 0 && <Bar label="Today" value={stats.today.focusMinutes} max={state.dailyFocusGoal}
              text={`${hours(stats.today.focusMinutes)} of ${hours(state.dailyFocusGoal)}`} />}
            {state.weeklyFocusGoal > 0 && <Bar label="Last 7 days" value={stats.week.focusMinutes} max={state.weeklyFocusGoal}
              text={`${hours(stats.week.focusMinutes)} of ${hours(state.weeklyFocusGoal)}`} />}
          </ul>
        </Card>
      )}
      <Card title="Blocked attempts, last 14 days">
        <div className="flex h-24 items-end gap-1" role="img"
          aria-label={`Blocked attempts per day: ${stats.days.map((d) => `${d.day} ${d.blocked}`).join(', ')}`}>
          {stats.days.map((d) => (
            <div key={d.day} title={`${d.day}: ${d.blocked}`} className="flex-1 rounded-t bg-accent"
              style={{ height: `${Math.max(d.blocked ? 6 : 2, (d.blocked / maxDay) * 100)}%`, opacity: d.blocked ? 1 : 0.3 }} />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Fewer is not a score. These numbers only show what happened.</p>
      </Card>
      <Card title="Most blocked sites">
        <ul>
          {stats.topDomains.map(([host, n]) => <Row key={host} title={host} detail={`${n} time${n === 1 ? '' : 's'}`} />)}
        </ul>
        <Notice text={stats.topDomains.length ? '' : 'Nothing blocked yet'} />
      </Card>
      <Card title="By list">
        <ul>
          {stats.categories.map(([id, n]) => (
            <Bar key={id} label={names[id] ?? id} value={n} max={stats.categories[0]?.[1] ?? 1} text={String(n)} />
          ))}
        </ul>
        <Notice text={stats.categories.length ? '' : 'Nothing blocked yet'} />
      </Card>
      <Card title="Goals and privacy">
        <form onSubmit={save} className="space-y-3">
          <label className="block">Daily focus goal (minutes, 0 = none){' '}
            <input type="number" className={`${inputClass} w-24`} min={0} max={MAX_DAILY_GOAL} value={daily}
              onChange={(e) => setDaily(Number(e.target.value))} />
          </label>
          <label className="block">Weekly focus goal (minutes, 0 = none){' '}
            <input type="number" className={`${inputClass} w-24`} min={0} max={MAX_WEEKLY_GOAL} value={weekly}
              onChange={(e) => setWeekly(Number(e.target.value))} />
          </label>
          <label className="block">Keep statistics for{' '}
            <select className={inputClass} value={retention} onChange={(e) => setRetention(Number(e.target.value))}>
              {RETENTION_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <Button type="submit">Save</Button>
            <Button quiet onClick={async () => { await act({ action: 'clearStats' }); setNotice('Statistics deleted'); }}>Delete statistics</Button>
          </div>
        </form>
        <Notice text={notice} />
        <p className="mt-2 text-xs text-muted">
          Stored only in this browser: counts per day and the site name (no pages or searches). The streak counts days that reach your daily goal, or any focus time if you set none.
        </p>
      </Card>
    </>
  );
}
