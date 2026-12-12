# Before you submit 1.0

The code is checked by 74 automated tests, a clean install, lint (0 errors),
an accessibility scan (0 violations on every screen, light and dark) and clicking
through every screen in a mocked browser. **It has not yet run in real Firefox.**
That is the one thing left that only you can do.

## 1. Real Firefox pass (about 30 minutes)
Install the built add-on temporarily (`about:debugging` > This Firefox > Load
Temporary Add-on > choose `manifest.json` in `.output/firefox-mv2`) and go through
the checklist in `README.md`. Pay most attention to:
- Updating over a BlockX install (sites, counter and pending removals kept).
- Blocking in normal and private windows; restoring a blocked tab at startup.
- Startup time and memory with all lists (expect about 1 s and 150 to 250 MB).
- A focus session in Strict mode; a schedule that crosses midnight.

## 2. Decisions only you can make
- **License** for HOLDFLOW (needed in the store form; it also decides whether
  GPL-3.0 lists such as HaGeZi could ever be bundled).
- **Support email/site** and where the privacy policy text lives.
- **Icon**: provide a real `public/icon.png`. The manifest uses one file for both
  48 and 96 pixels; add `icon-48.png` and `icon-96.png` and point the manifest at
  them to silence the lint warning.

## 3. Build and submit
```
npm install
npm test
npm run lists:check
npm run zip
```
Upload `.output/holdflow-1.0.0-firefox.zip`, and when asked for source code
`.output/holdflow-1.0.0-sources.zip`. Text for the form: `docs/store-listing.md`.
Screenshots: `store/screenshots/`.

## 4. After release
- Watch for false-positive reports; add them to `lists/allow.txt`.
- Merge the weekly list-update pull request after a quick look.
