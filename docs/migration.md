# Moving from BlockX to HOLDFLOW

HOLDFLOW keeps BlockX's add-on ID (`blockx@medmystgon.gmail.com`), so it installs
as an **update**, not a new add-on. Your data is read, not replaced.

## What carries over
| BlockX data | In HOLDFLOW |
|---|---|
| Custom blocked sites and pages | My sites (same rules) |
| Pending removals and their countdowns | Kept, with the time they unlock |
| Blocked-attempts counter | Lifetime counter |
| Default list | Adult content (now the community list, see below) |

BlockX's original storage keys (`customPatterns`, `blockCount`, `pendingRemovals`)
are never deleted. Downgrading is therefore possible, though new features will
be missing.

## What changes
- The adult list is now The Block List Project's list (about 937,000 sites).
  To add BlockX's own list on top, put `default-blocklist.txt` in
  `lists/curated/adult.txt` and run `npm run lists:update` before building.
- Page rules are exact: BlockX ignored everything after the `?`, so blocking one
  YouTube video blocked every `/watch` page; HOLDFLOW blocks only that video. A
  rule `/user` no longer matches `/username`.
- Removing a block now waits for your delay in Protected mode (the default).
  Choose Normal in Settings for no wait.
- The first launch shows a short setup.

## Storage versions
HOLDFLOW stores one record named `holdflow`. Its version is checked on every
start and upgraded step by step (v1 to v8 as of 1.0). A version it does not
recognise stops the extension from writing, so data is never overwritten by an
older release.

## Checks before you rely on it
After updating: open My sites (your entries are there), the popup (counter
unchanged), and a blocked site (blocked page appears). Then allow private
windows if you used them.
