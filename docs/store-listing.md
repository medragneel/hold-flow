# Add-on store listing (addons.mozilla.org)

Text to paste into the submission form. Check the field limits shown in the form.

## Name
HOLDFLOW

## Summary (250 characters maximum)
Block distracting and adult websites, run focus sessions and schedules, and see your progress. Private by design: no account, no tracking, everything stays in your browser.

## Description
HOLDFLOW helps you take control of your attention. You decide what to block, and it
makes impulsive changes harder, without guilt or noise.

**Block what you choose**
- Eight categories: adult content, social media, video and streaming, gaming, gambling, shopping, forums and news. Turn each on or off.
- Add your own sites, or a single page (for example only YouTube Shorts).
- Built-in lists of about 1.28 million sites from The Block List Project (public domain), with the source and license shown in the app.
- Exceptions for anything blocked by mistake.

**Build better habits**
- Focus sessions of 25, 45, 60 minutes or your own length.
- Schedules by day and time, such as social media 9 to 5 on weekdays.
- A calm blocked page with your own goal and a short breathing exercise.
- Progress that shows what happened, not a score: blocked attempts, focus time, streak and goals.

**Friction that helps**
- Protected mode: removing a block waits for a delay you choose (default 30 minutes) and can be cancelled.
- Strict mode: during a focus session nothing can be unblocked.
- Adding protection is always instant.

**Private by design**
- No account. No servers. No analytics. Nothing is sent anywhere.
- Your sites, settings and statistics stay in this browser. Statistics keep only the site name, never pages or searches, for 7 to 365 days (you choose), and you can delete them at any time.
- Block lists come with the extension. Nothing is downloaded while you browse.

**Good to know**
- Allow HOLDFLOW in private windows (about:addons) for it to block there.
- Protection modes add friction; they do not stop you from removing the add-on.
- Desktop Firefox 140 or newer.

Updating from BlockX? HOLDFLOW keeps your sites, counter and pending removals.

## Suggested categories and tags
Privacy & Security (or the closest fit in the current list). Tags: website blocker, focus, productivity, parental controls, self-control, digital wellbeing.

## Support and privacy links
Support site and email: the maintainer's. Privacy policy: paste the text of `docs/privacy.md`
(the form accepts text) or link to it in the repository.

## Notes to reviewer
- Source and build steps: `docs/building.md` (sources zip attached). No remotely
  hosted code; the only `fetch` reads the extension's own bundled files.
- Data collection: none (`data_collection_permissions: none`).
- Permissions:
  - `webRequest`, `webRequestBlocking`, `<all_urls>`: the extension checks each
    page address as it loads and redirects blocked pages to its own page. The
    address is compared in memory with the bundled lists and not kept. Only
    top-level page loads are redirected; other requests to blocked sites are
    cancelled.
  - `tabs`: reads the active tab's address for the popup and catches blocked
    addresses on sites that change URL without reloading.
  - `storage`: local settings.
- The add-on ID is unchanged from the previous BlockX release so that users
  update in place and keep their data.
- `public/blocklists/*.txt` are large generated data files (about 24 MB, one
  site per line). `lists/sources.json` and `docs/blocklists.md` describe how they
  are produced.
- Validator note: `UNSAFE_VAR_ASSIGNMENT` (innerHTML) comes from the bundled
  react-dom library. The extension's own code never assigns `innerHTML`.
- Content: the adult-content list is a list of domain names. The add-on contains
  no adult material.

## Screenshots (store/screenshots/)
1. Overview 2. Blocklists 3. Focus session 4. Schedules 5. Progress 6. Blocked page
7. Popup 8. Light theme 9. First-run setup. Rendered from the real interface
with sample data.

## Version notes (this version)
See RELEASE_NOTES.md.
