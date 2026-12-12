import { browser } from 'wxt/browser';

const $ = (id: string) => document.getElementById(id)!;

const back = $('back');
back.hidden = history.length <= 1;
back.addEventListener('click', () => history.back());

// Websites can put this page in a frame; never show the personal goal there.
if (window.top === window) {
  browser.runtime.sendMessage({ action: 'getGoal' }).then((res: any) => {
    if (res?.focus) {
      const minutes = Math.ceil(res.focus.remainingMs / 60_000);
      $('focus').textContent = `Focus session ${res.focus.paused ? 'paused' : 'running'}: ${minutes} min left`;
      $('focus').hidden = false;
    }
    if (!res?.goal) return;
    $('goal').textContent = res.goal;
    $('goal').hidden = false;
  }, () => {});
}

// 4 seconds in, 6 seconds out, in step with the circle.
let running = false;
$('breathe').addEventListener('click', () => {
  if (running) return;
  running = true;
  $('breathe').hidden = true;
  $('breath').hidden = false;
  const cycle = () => {
    $('cue').textContent = 'Breathe in';
    setTimeout(() => ($('cue').textContent = 'Breathe out'), 4000);
  };
  cycle();
  setInterval(cycle, 10_000);
});
