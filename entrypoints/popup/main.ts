import { browser } from 'wxt/browser';
import { MAX_IMPORT_CHARS, type Message } from '../../src/services/messages';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const send = (msg: Message): Promise<any> => browser.runtime.sendMessage(msg);
const say = (text: string) => ($('status').textContent = text);

function el(tag: string, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(text: string, onClick: () => unknown, className = '') {
  const b = el('button', text, className) as HTMLButtonElement;
  b.type = 'button';
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await onClick();
    } catch {
      say('Something went wrong. Nothing was changed.');
      b.disabled = false;
    }
  });
  return b;
}

let ticker: ReturnType<typeof setInterval> | undefined;

/** A countdown label plus a Confirm button that appears when the wait is over. */
function countdown(unlocksAt: number, onConfirm: () => unknown, ticks: (() => void)[]) {
  const label = el('span', '', 'muted');
  const confirm = button('Confirm', onConfirm);
  const tick = () => {
    const left = Math.max(0, Math.ceil((unlocksAt - Date.now()) / 1000));
    label.textContent = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Ready';
    confirm.hidden = left > 0;
  };
  tick();
  ticks.push(tick);
  return [label, confirm];
}

function renderAllowlist(state: any, ticks: (() => void)[]) {
  const list = $('allowlist');
  list.textContent = '';
  for (const { domain, scope, active, unlocksAt, conflicts } of state.allowlist) {
    const act = (action: 'confirmAllow' | 'removeAllow') => async () => {
      await send({ action, domain });
      await render();
    };
    const info = el('span', domain);
    const detail = [
      scope === 'subdomains' ? 'with subdomains' : 'this domain only',
      conflicts.length ? `overrides ${conflicts.join(', ')}` : 'nothing blocks it now',
    ];
    info.append(el('div', detail.join(' · '), 'muted'));
    const actions = el('div');
    if (!active) actions.append(...countdown(unlocksAt, act('confirmAllow'), ticks));
    actions.append(button(active ? 'Remove' : 'Cancel', act('removeAllow'), 'secondary'));
    const item = el('li');
    item.append(info, actions);
    list.append(item);
  }
}

function renderCategories(state: any, ticks: (() => void)[]) {
  const list = $('categories');
  list.textContent = '';
  for (const { id, name, description, count } of state.categoryList) {
    const on = state.categories[id];
    const unlocksAt = state.pendingCategories[id];
    const act = (action: 'enableCategory' | 'requestDisableCategory' | 'disableCategory') => async () => {
      await send({ action, category: id });
      await render();
    };
    const info = el('span', name);
    info.title = description;
    info.append(el('small', ` ${count} sites · ${on ? 'On' : 'Off'}`, 'muted'));
    const actions = el('div');
    if (!on) actions.append(button('Turn on', act('enableCategory')));
    else if (!unlocksAt) actions.append(button('Turn off', act('requestDisableCategory'), 'secondary'));
    else {
      actions.append(
        ...countdown(unlocksAt, act('disableCategory'), ticks),
        button('Keep on', act('enableCategory'), 'secondary'),
      );
    }
    const item = el('li');
    item.append(info, actions);
    list.append(item);
  }
}

async function renderState() {
  const state = await send({ action: 'getState' });
  $('blockCount').textContent = String(state.blockCount);
  const builtIn = state.categoryList
    .filter((c: { id: string }) => state.categories[c.id])
    .reduce((sum: number, c: { count: number }) => sum + c.count, 0);
  $('summary').textContent = `${builtIn} category entries + ${state.sites.length} of yours`;
  $('removalNote').textContent =
    `Removing a block, turning off a category or adding an exception takes ${state.removalDelayMinutes} minutes.`;

  const list = $('list');
  list.textContent = '';
  clearInterval(ticker);
  const ticks: (() => void)[] = [];
  renderCategories(state, ticks);
  renderAllowlist(state, ticks);

  for (const { pattern } of state.sites) {
    const item = el('li');
    const actions = el('div');
    const entry = state.pending[pattern];
    const act = async (action: 'requestRemoval' | 'cancelRemoval' | 'removePattern') => {
      await send({ action, pattern });
      await render();
    };

    if (!entry) {
      actions.append(button('Remove', () => act('requestRemoval'), 'secondary'));
    } else {
      actions.append(
        ...countdown(entry.unlocksAt, () => act('removePattern'), ticks),
        button('Keep blocked', () => act('cancelRemoval'), 'secondary'),
      );
    }
    item.append(el('span', pattern.replace(/^\*:\/\/(\*\.)?/, '').replace(/\/\*$/, '')), actions);
    list.append(item);
  }
  if (ticks.length) ticker = setInterval(() => ticks.forEach((t) => t()), 1000);
}

async function renderCurrentTab() {
  const box = $('current');
  box.textContent = '';
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const info = tab?.url ? await send({ action: 'analyzeUrl', url: tab.url }) : { supported: false };

  if (!info.supported) {
    box.append(el('div', 'Open a website to block it', 'muted'));
    return;
  }
  box.append(el('div', info.host, 'host'));
  if (info.exception) {
    box.append(el('div', `Allowed by your exception for ${info.exception}`, 'muted'));
    box.append(button('Remove exception', async () => {
      await send({ action: 'removeAllow', domain: info.exception });
      await render();
    }));
    return;
  }
  if (info.siteBlocked) {
    box.append(el('div', 'This site is already blocked', 'muted'));
    return;
  }
  const block = (scope: 'site' | 'page') => async () => {
    await send({ action: 'blockUrl', url: tab!.url!, scope });
    await render();
  };
  box.append(button('Block entire site', block('site')));
  if (info.pageBlocked) box.append(el('div', 'This page is already blocked', 'muted'));
  else if (info.pagePattern) box.append(' ', button('Block this page only', block('page'), 'secondary'));
}

async function render() {
  await Promise.all([renderState(), renderCurrentTab()]);
}

async function importText(text: string) {
  if (text.length > MAX_IMPORT_CHARS) return say('That list is too large (limit 2 MB)');
  const res = await send({ action: 'importText', text });
  if (!res.success) return say(res.error ?? 'Import failed');
  const first = res.errors[0];
  say(
    `Imported ${res.added}, ${res.duplicates} already listed, ${res.invalid} skipped` +
      (first ? `. Line ${first.line}: ${first.reason}` : ''),
  );
  $<HTMLTextAreaElement>('bulk').value = '';
  await render();
}

async function exportList() {
  const { sites } = await send({ action: 'getState' });
  if (!sites.length) return say('Nothing to export yet');
  const content = `# HOLDFLOW blocklist\n${sites.map((s: { pattern: string }) => s.pattern).join('\n')}\n`;
  const href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = href;
  a.download = `holdflow-backup-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(href);
  }, 200);
}

const fail = () => say('Could not reach your settings. Restart Firefox and try again.');

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('patternInput');
  if (!input.value.trim()) return;
  const res = await send({ action: 'addPattern', pattern: input.value }).catch(fail);
  if (!res) return;
  if (!res.success) return say(res.error);
  input.value = '';
  say(res.warning ?? '');
  await render();
});
$('allowForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('allowInput');
  if (!input.value.trim()) return;
  const scope = $<HTMLInputElement>('allowSubdomains').checked ? 'subdomains' : 'exact';
  const res = await send({ action: 'requestAllow', domain: input.value, scope }).catch(fail);
  if (!res) return;
  if (!res.success) return say(res.error);
  input.value = '';
  say('Exception requested. Confirm it when the timer ends.');
  await render();
});
$('reset').addEventListener('click', () => send({ action: 'resetCount' }).then(renderState).catch(fail));
$('import').addEventListener('click', () => importText($<HTMLTextAreaElement>('bulk').value).catch(fail));
$('export').addEventListener('click', () => exportList().catch(fail));

// Drag and drop: a file picker would close the popup.
document.body.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('dragover');
});
document.body.addEventListener('dragleave', () => document.body.classList.remove('dragover'));
document.body.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragover');
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  if (!/\.(txt|csv)$/i.test(file.name)) return say('Drop a .txt or .csv file');
  await importText(await file.text()).catch(fail);
});

render().catch(fail);
