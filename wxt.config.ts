import { existsSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

// Files carried over from BlockX. Building without them would silently ship a
// blocker with almost nothing to block, so fail loudly instead.
const REQUIRED = ['public/blocklists/adult.txt', 'public/icon.png'];

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  zip: { excludeSources: ['store/**', 'lists/backup/**', 'node_modules/**', '.output/**'] },
  vite: () => ({ plugins: [tailwindcss()] }),
  hooks: {
    'build:before': () => {
      const missing = REQUIRED.filter((f) => !existsSync(f));
      if (missing.length) throw new Error(`Copy these from BlockX first: ${missing.join(', ')}`);
    },
  },
  manifest: {
    name: 'HOLDFLOW',
    description: 'Take control of your attention. Block distracting websites, privately.',
    permissions: ['webRequest', 'webRequestBlocking', '<all_urls>', 'storage', 'tabs'],
    icons: { 48: 'icon.png', 96: 'icon.png' },
    browser_action: { default_icon: 'icon.png', default_title: 'HOLDFLOW' },
    web_accessible_resources: ['blocked.html'],
    incognito: 'spanning',
    browser_specific_settings: {
      gecko: {
        // Must stay the BlockX ID: a new ID is a new add-on with empty storage.
        id: 'blockx@medmystgon.gmail.com',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
    },
  },
});
