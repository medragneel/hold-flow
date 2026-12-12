import { browser } from 'wxt/browser';
import { createController } from '../src/core/controller';
import { isMessage } from '../src/services/messages';

export default defineBackground(() => {
  const url = (path: string) => browser.runtime.getURL(path as '/blocked.html');
  const blockedPage = url('/blocked.html');

  const controller = createController(browser.storage.local, async (file) => {
    const res = await fetch(url(`/${file}`));
    return res.text();
  });

  let loaded = false;
  controller.ready.then(() => (loaded = true));

  const count = (url: string) => controller.countBlock(url).catch((e) => console.error(e));

  function decide(details: { url: string; type: string }) {
    if (!controller.isBlocked(details.url)) return {};
    if (details.type === 'main_frame') count(details.url);
    // Only a page navigation is redirected; frames, images and scripts are dropped.
    return details.type === 'main_frame' ? { redirectUrl: blockedPage } : { cancel: true };
  }

  // Registered immediately: requests made while the browser is still starting
  // wait for the lists to load instead of slipping through.
  browser.webRequest.onBeforeRequest.addListener(
    ((details: { url: string; type: string }) =>
      loaded ? decide(details) : controller.ready.then(() => decide(details))) as any,
    { urls: ['<all_urls>'] },
    ['blocking'],
  );

  // Single-page apps change the address without a request (Reddit, YouTube...).
  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (!change.url || !controller.isBlocked(change.url)) return;
    count(change.url);
    browser.tabs.update(tabId, { url: blockedPage, loadReplace: true } as any);
  });

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (await controller.installed(reason)) {
      await browser.tabs.create({ url: url('/onboarding.html') });
    }
  });

  browser.runtime.onMessage.addListener(((raw: unknown, sender: { id?: string }) => {
    if (sender.id !== browser.runtime.id || !isMessage(raw)) {
      return Promise.resolve({ success: false, error: 'Rejected message' });
    }
    return controller.handle(raw);
  }) as any);
});
