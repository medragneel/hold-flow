# HOLDFLOW v0.1

## First-time setup
1. Copy `default-blocklist.txt` and `icon.png` from BlockX into `public/`.
2. `npm install`

## Commands
- `npm run dev`      run in Firefox with reload
- `npm test`         unit tests
- `npm run compile`  type check
- `npm run build`    output in `.output/firefox-mv2`
- `npm run zip`      package for addons.mozilla.org

## Manual checks before release
- [ ] Install BlockX, add sites, start a removal, then load HOLDFLOW over it: list, timer and counter remain.
- [ ] Restart Firefox with a blocked site as a restored tab: it is blocked.
- [ ] Navigate inside Reddit (no reload) to a blocked subreddit: it is blocked.
- [ ] "Block this page only" on a YouTube video leaves other videos open.
- [ ] Private window: enable "Run in Private Windows" in add-on settings, then confirm blocking.
- [ ] Drag-and-drop import and export from the popup.

## Notes
- Keep the add-on ID in `wxt.config.ts`, otherwise users lose their data.
- Manifest V2 is kept on purpose for blocking `webRequest` in Firefox.
- Not done yet: categories, protection mode switching, daily statistics, onboarding, React/Tailwind UI.
