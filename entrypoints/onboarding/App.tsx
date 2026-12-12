import { useCallback, useState } from 'react';
import { browser } from 'wxt/browser';
import { Button, Card, PrivateWindowsNotice, inputClass } from '../../src/components/ui';
import { blocklistCatalog, type CategoryId } from '../../src/features/blocklists/catalog';
import { DELAY_OPTIONS, MAX_GOAL_LENGTH, formatDelay, type ProtectionMode } from '../../src/features/protection';
import { send, useData, type Summary } from '../../src/ui/api';

const STEPS = ['Welcome', 'What to block', 'Protection', 'Your goal'];

export default function App() {
  const { data } = useData(useCallback(() => send<Summary>({ action: 'getSummary' }), []));
  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<CategoryId[]>(
    blocklistCatalog.filter((c) => c.enabledByDefault).map((c) => c.id),
  );
  const [mode, setMode] = useState<ProtectionMode>('protected');
  const [delay, setDelay] = useState(30);
  const [goal, setGoal] = useState('');
  const [error, setError] = useState('');

  const toggle = (id: CategoryId) =>
    setCategories((now) => (now.includes(id) ? now.filter((c) => c !== id) : [...now, id]));

  const finish = async () => {
    const res = await send({ action: 'completeOnboarding', categories, mode, delayMinutes: delay, goal });
    if (!res.success) setError(res.error ?? 'Could not save');
  };

  const done = data?.onboardingCompleted;

  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <div className="font-bold tracking-[0.2em]">HOLDFLOW</div>
      {!data && <p className="text-muted">Loading…</p>}

      {done && (
        <>
          <h1 className="text-2xl font-semibold">You are set up.</h1>
          <PrivateWindowsNotice />
          <p className="text-muted">Change anything later from the dashboard.</p>
          <Button onClick={() => location.assign(browser.runtime.getURL('/dashboard.html'))}>Open dashboard</Button>
        </>
      )}

      {data && !done && (
        <>
          <p className="text-xs text-muted">Step {step + 1} of {STEPS.length}</p>
          <h1 className="text-2xl font-semibold">{STEPS[step]}</h1>

          {step === 0 && (
            <Card>
              <p>Take control of your attention. HOLDFLOW blocks the sites you choose and makes it
                harder to undo that on impulse.</p>
              <p className="mt-2 text-muted">Everything stays on this device. No account, no tracking.</p>
            </Card>
          )}

          {step === 1 && (
            <Card>
              {blocklistCatalog.map((c) => (
                <label key={c.id} className="block py-1.5">
                  <input type="checkbox" checked={categories.includes(c.id)} onChange={() => toggle(c.id)} />{' '}
                  {c.name} <span className="text-xs text-muted">{c.description}</span>
                </label>
              ))}
            </Card>
          )}

          {step === 2 && (
            <Card>
              <label className="block py-1">
                <input type="radio" name="mode" checked={mode === 'protected'} onChange={() => setMode('protected')} />{' '}
                Protected: wait before anything is unblocked (recommended)
              </label>
              <label className="block py-1">
                <input type="radio" name="mode" checked={mode === 'normal'} onChange={() => setMode('normal')} />{' '}
                Normal: change lists freely
              </label>
              {mode === 'protected' && (
                <label className="mt-2 block">
                  Waiting time{' '}
                  <select className={inputClass} value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
                    {DELAY_OPTIONS.map((m) => <option key={m} value={m}>{formatDelay(m)}</option>)}
                  </select>
                </label>
              )}
              <p className="mt-3 text-xs text-muted">
                This adds friction, not a lock: an add-on can still be disabled in Firefox.
              </p>
            </Card>
          )}

          {step === 3 && (
            <>
              <Card>
                <p className="mb-2 text-muted">Optional. You will see it on the blocked page.</p>
                <input className={`${inputClass} w-full`} aria-label="Your goal" maxLength={MAX_GOAL_LENGTH}
                  placeholder="Finish my project by June" value={goal} onChange={(e) => setGoal(e.target.value)} />
              </Card>
              <PrivateWindowsNotice />
            </>
          )}

          {error && <p role="alert" className="text-danger">{error}</p>}
          <div className="flex gap-2">
            {step > 0 && <Button quiet onClick={() => setStep(step - 1)}>Back</Button>}
            {step < STEPS.length - 1
              ? <Button onClick={() => setStep(step + 1)}>Next</Button>
              : <Button onClick={finish}>Finish setup</Button>}
          </div>
        </>
      )}
    </main>
  );
}
