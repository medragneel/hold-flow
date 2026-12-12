import { useCallback } from 'react';
import { browser } from 'wxt/browser';
import { Button, Card, PrivateWindowsNotice } from '../../src/components/ui';
import { formatDelay } from '../../src/features/protection';
import { useNow, send, useData, type Summary, type UrlInfo } from '../../src/ui/api';

async function load() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  const [summary, info] = await Promise.all([
    send<Summary>({ action: 'getSummary' }),
    send<UrlInfo>({ action: 'analyzeUrl', url }),
  ]);
  return { url, summary, info };
}

function CurrentSite({ url, info, reload }: { url: string; info: UrlInfo; reload: () => void }) {
  if (!info.supported) return <p className="text-muted">Open a website to block it.</p>;

  const block = (scope: 'site' | 'page') => async () => {
    await send({ action: 'blockUrl', url, scope });
    reload();
  };
  const status = info.exception
    ? `Allowed by your exception for ${info.exception}`
    : info.blockedBy.length ? `Blocked by ${info.blockedBy.join(', ')}` : 'Not blocked';

  return (
    <>
      <div className="break-all text-base font-semibold">{info.host}</div>
      <p className="mb-3 text-muted">{status}</p>
      <div className="flex flex-wrap gap-2">
        {info.exception ? (
          <Button onClick={async () => {
            await send({ action: 'removeAllow', domain: info.exception! });
            reload();
          }}>Remove exception</Button>
        ) : (
          <>
            {!info.siteBlocked && <Button onClick={block('site')}>Block site</Button>}
            {!info.pageBlocked && info.pagePattern && (
              <Button quiet onClick={block('page')}>Block this page</Button>
            )}
          </>
        )}
      </div>
    </>
  );
}

function FocusLine({ focus }: { focus: NonNullable<Summary['focus']> }) {
  const now = useNow();
  const left = focus.endsAt === null ? focus.remainingMs : Math.max(0, focus.endsAt - now);
  const minutes = Math.ceil(left / 60_000);
  return (
    <Card>
      <div className="font-semibold">Focus session{focus.paused ? ' (paused)' : ''}</div>
      <div className="text-muted">{minutes} min left · {focus.categories.join(', ')}</div>
    </Card>
  );
}

export default function App() {
  const { data, error, reload } = useData(useCallback(load, []));

  return (
    <main className="w-[340px] space-y-3 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-sm font-bold tracking-[0.2em]">HOLDFLOW</h1>
        {data && (
          <span className="rounded-full border border-line px-2 py-0.5 text-xs text-good">
            {data.summary.protectionMode === 'normal'
              ? 'Normal mode'
              : `${data.summary.protectionMode === 'strict' ? 'Strict' : 'Protected'} · ${formatDelay(data.summary.removalDelayMinutes)}`}
          </span>
        )}
      </header>

      {error && <p role="alert" className="text-danger">Could not reach your settings. Restart Firefox and try again.</p>}
      {!data && !error && <p className="text-muted">Loading…</p>}

      {data && (
        <>
          <PrivateWindowsNotice />
          {!data.summary.onboardingCompleted && (
            <Button onClick={async () => {
              await browser.tabs.create({ url: browser.runtime.getURL('/onboarding.html') });
              window.close();
            }}>Finish setup</Button>
          )}
          {data.summary.focus && <FocusLine focus={data.summary.focus} />}
          {data.summary.activeSchedules.length > 0 && (
            <Card>
              <div className="font-semibold">Schedule active</div>
              <div className="text-muted">{data.summary.activeSchedules.join(', ')}</div>
            </Card>
          )}
          <Card><CurrentSite url={data.url} info={data.info} reload={reload} /></Card>
          <Card>
            <div className="flex justify-between">
              <div>
                <div className="text-2xl font-semibold text-good">{data.summary.blockedToday}</div>
                <div className="text-xs text-muted">blocked today · {data.summary.blockCount} in total</div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-semibold">{data.summary.activeCategories.length}</div>
                <div className="text-xs text-muted">categories on · {data.summary.siteCount} own sites</div>
              </div>
            </div>
          </Card>
          <Button quiet onClick={async () => {
            await browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
            window.close();
          }}>Open dashboard</Button>
        </>
      )}
    </main>
  );
}
