import { browser } from 'wxt/browser';
import { parseListLines } from '../../src/core/patterns';
import type { Message } from '../../src/services/messages';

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
    `Removing an entry or turning off a category takes ${state.removalDelayMinutes} minutes.`;

  const list = $('list');
  list.textContent = '';
  clearInterval(ticker);
  const ticks: (() => void)[] = [];
  renderCategories(state, ticks);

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
  const patterns = parseListLines(text);
  if (!patterns.length) return say('No domains found');
  const res = await send({ action: 'importPatterns', patterns });
  if (!res.success) return say('Import failed');
  say(`Imported ${res.added}, ${res.duplicates} already listed, ${res.invalid} invalid`);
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
  say('');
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
