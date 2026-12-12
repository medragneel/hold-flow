# HOLDFLOW v0.9 (beta)

## First-time setup
1. Copy BlockX's `icon.png` to `public/`.
2. `npm install`
3. Optional: to add BlockX's own adult list on top of the community list, copy `default-blocklist.txt` to `lists/curated/adult.txt` and run `npm run lists:update`.

The community lists are already generated in `public/blocklists/` (see `docs/blocklists.md`).

## Commands
- `npm run dev`      run in Firefox with reload
- `npm test`         unit tests
- `npm run compile`  type check
- `npm run build`    output in `.output/firefox-mv2`
- `npm run zip`      package for addons.mozilla.org
- `npm run lists:update`  download, merge and validate community lists
- `npm run lists:check`   validate the generated lists

## Manual checks before release
- [ ] Install BlockX, add sites, start a removal, then load HOLDFLOW over it: list, timer and counter remain.
- [ ] Restart Firefox with a blocked site as a restored tab: it is blocked.
- [ ] Navigate inside Reddit (no reload) to a blocked subreddit: it is blocked.
- [ ] "Block this page only" on a YouTube video leaves other videos open.
- [ ] Private window: enable "Run in Private Windows" in add-on settings, then confirm blocking.
- [ ] Turn a category on, check a site in it, and confirm turning it off waits 30 minutes.
- [ ] Allow a blocked domain: still blocked during the wait, open after confirming.
- [ ] Fresh profile: setup opens once. Updating from BlockX: it does not.
- [ ] The private-window warning disappears after allowing it in Add-ons.
- [ ] Set a goal, visit a blocked site: the goal and breathing exercise show.
- [ ] Start a 5-minute focus session blocking a normally-off category: its sites are blocked, and open again when time is up (also after restarting Firefox mid-session).
- [ ] Strict mode: during a session, "Remove", "Turn off", Pause and End early all refuse.
- [ ] Add a schedule covering the current time for a normally-off category: its sites are blocked now, and the popup shows "Schedule active". Change the time so it is outside the window: open again.
- [ ] A schedule that runs past midnight (for example 22:00 to 06:00) blocks late at night and in the early morning, and starts on the day you ticked.
- [ ] Removing a schedule waits for the delay in Protected mode; Strict mode refuses during a focus session.
- [ ] Visit a blocked site a few times: Progress shows today's and this week's counts, the host name (no path) under Most blocked sites, and the popup shows "blocked today".
- [ ] Finish a 5-minute focus session: focus time and sessions go up; set a daily goal and the bar and streak follow.
- [ ] Set retention to 7 days, or press Delete statistics: older figures disappear; the lifetime counter stays.
- [ ] Updating from v0.7: past sessions appear as focus time.
- [ ] Beta: cold-start Firefox with all lists bundled; a blocked site opened as a restored tab is blocked, and the add-on does not slow startup noticeably (about 1 s to load).
- [ ] Blocklists page shows each category's entry count, source, and updated date; "Where the lists come from" lists the licenses.
- [ ] Search "tumblr" in Blocklists: finds blog subdomains but tumblr.com itself opens.
- [ ] reddit.com and en.wikipedia.org open with only Adult content on.
- [ ] Check memory in about:memory or Task Manager (about:processes): the add-on uses roughly 150 to 250 MB with every list loaded.
- [ ] "Open dashboard" from the popup; import a file and export from My sites.

## List formats and exceptions
- Accepted: one domain or URL per line, hosts lines (`0.0.0.0 site.com`), `||site.com^`.
- Other filter syntax, including `@@` allow rules, is skipped and reported.
- Order: exceptions first, then categories, then your own list.
- An exception covers one domain, or its subdomains too if ticked. It never covers the parent.
- Exceptions are not exported or imported, so a file cannot skip the waiting period.

## Notes
- Keep the add-on ID in `wxt.config.ts`, otherwise users lose their data.
- Manifest V2 is kept on purpose for blocking `webRequest` in Firefox.
- Schedules use this computer's clock and time zone. They can be added or removed, not edited, so a change cannot weaken protection without the wait.
- Statistics keep per-day counts, host names and focus minutes only, for 7 to 365 days (default 90), in this browser. "This week" means the last 7 days.
- Lists update by shipping a new version of the extension (weekly pull request, reviewed by a person). There is no download inside the browser.
- Streaming, gaming, shopping, forums and news only have short hand-picked starter lists: no good community source was found. Contributions go in `lists/curated/`.
- Not done yet: public release (v1.0): store listing, screenshots, final regression run.
