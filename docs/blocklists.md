# Blocklists

## Where the lists come from
| Category | Community source | Hand-picked (`lists/curated/`) |
|---|---|---|
| Adult content | The Block List Project: Porn | optional (add your own, for example BlockX's list) |
| Social media | The Block List Project: Facebook, Twitter, TikTok | yes |
| Gambling | The Block List Project: Gambling | yes |
| Video & streaming, Gaming, Shopping, Forums, News | none yet | yes (short starter lists) |

All sources are configured in `lists/sources.json`, with license and
repository. The Block List Project is released under the Unlicense (public
domain). Each generated file names its sources in its header, and the Blocklists
page shows them.

### Reviewed and left off
- **The Block List Project: YouTube**: holds about 24,000 `googlevideo.com`
  server names, not `youtube.com`, so it does not do what the category promises.
- **StevenBlack hosts, porn extension** (MIT): the file also contains the whole
  ad and malware list, which is not what "Adult content" means.
- **HaGeZi** (GPL-3.0): bundling its lists means releasing HOLDFLOW under a
  GPL-compatible license. Decide the license first, then confirm the file URL.

## How a list is built
`npm run lists:update` runs this for each category:

1. Download each enabled source (https only, 3 tries, 200 MB limit).
2. Read it (plain, hosts or `||domain^`). Entries with a path are skipped.
3. **Refuse the source** if it has no domains, if more than 5% of lines are not
   understood (the format probably changed), or if it shrank below 70% of the
   previous version.
4. Merge sources with `lists/curated/<file>`.
5. Remove allow-listed domains (`lists/allow.txt`) from the *community* data. An
   entry removes that exact domain only, never its subdomains. Curated entries
   are never removed.
6. Remove subdomains whose parent is already listed (`a.com` already covers
   `x.a.com`).
7. **Refuse the category** if the result is empty or below 70% of the previous
   file.
8. Write the new file atomically, keep the previous one in `lists/backup/`, and
   update `public/blocklists/meta.json`.

If anything is refused, the current file is left in place, the problem is
printed, and the command exits with 1. `--force` accepts a large shrink after you
have checked it. `npm run lists:check` re-validates the files (CI runs it).

Output files carry no dates, so a run with no upstream change produces identical
files and no pull request.

## Compiled format
```
# holdflow-list v1
# category: adult
# domains: 937158
# source: The Block List Project: Porn (Unlicense (public domain)) https://...
example.com
other.net
```
One site per line, lowercase, no duplicates, no redundant subdomains. A site
blocks all its subdomains and pages. Path rules, if any, are written as
`*://*.site.com/page*` lines before the domains. The extension loads this format
directly. Any other file (hand-written lists, imports) goes through the full
parser.

## Weekly automation
`.github/workflows/update-blocklists.yml` runs every Monday (and on demand):
update, check, test, then opens a **pull request**. Nothing is merged
automatically, so a person looks at changes before they ship.

## Fixing a false positive
Add the domain to `lists/allow.txt` and run `npm run lists:update`. The generated
files are then rebuilt without it. Users can also add an exception in the
dashboard.

## Size and speed
The bundled lists hold about 1.28 million domains (adult 937k, gambling 343k).
Measured in Node: all lists load in about 1 second and use about 140 MB of
memory; 10,000 address checks across all lists take about 150 ms. The
repository holds about 23 MB of list files and the packaged extension a few MB
compressed.
