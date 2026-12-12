import { useState, type ReactNode } from 'react';
import { usePrivateAccess, useNow } from '../ui/api';

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      {title && <h2 className="mb-3 font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Button({ children, onClick, quiet, type = 'button' }: {
  children: ReactNode;
  onClick?: () => unknown;
  quiet?: boolean;
  type?: 'button' | 'submit';
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | false>(false);
  const click = async () => {
    if (!onClick) return;
    setBusy(true);
    setFailed(false);
    try {
      await onClick();
    } catch (e) {
      setFailed(e instanceof Error && e.message ? e.message : 'Failed, retry');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type={type}
      disabled={busy}
      onClick={click}
      className={`rounded-lg px-3 py-1.5 font-medium disabled:opacity-50 ${
        quiet ? 'border border-line bg-transparent' : 'bg-accent text-white'
      }`}
    >
      {failed || children}
    </button>
  );
}

/** Time left, then a Confirm button once the wait is over. */
export function Countdown({ until, onConfirm }: { until: number; onConfirm: () => unknown }) {
  const left = Math.max(0, Math.ceil((until - useNow()) / 1000));
  if (!left) return <Button onClick={onConfirm}>Confirm</Button>;
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(left / 3600);
  const minutes = Math.floor((left % 3600) / 60);
  return (
    <span className="tabular-nums text-muted">
      {hours ? `${hours}:${two(minutes)}` : minutes}:{two(left % 60)}
    </span>
  );
}

export function Row({ title, detail, children }: {
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2.5 first:border-t-0">
      <div className="min-w-0 break-all">
        <div className="font-medium">{title}</div>
        {detail && <div className="text-xs text-muted">{detail}</div>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </li>
  );
}

export function PrivateWindowsNotice() {
  if (usePrivateAccess() !== false) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger p-3">
      <strong>Private windows are not protected.</strong>
      <p className="text-muted">
        Open Add-ons and themes (Ctrl+Shift+A), choose HOLDFLOW, then set “Run in Private Windows” to Allow.
      </p>
    </div>
  );
}

export const inputClass = 'rounded-lg border border-line bg-bg px-3 py-1.5';
