# HOLDFLOW privacy

HOLDFLOW works entirely on your computer. It has no account, no server and no
analytics, and it sends nothing anywhere.

## What it stores (in this browser only)
- Your blocked sites, exceptions, schedules, focus sessions and settings.
- Your goal text, if you write one.
- Statistics: per day, the number of blocked attempts, the **site name** that
  was blocked (never the page, path or search), the list it belonged to, and
  focus minutes. Kept 7 to 365 days (default 90). Delete them any time in
  Progress > Delete statistics.

## What it does not do
- No browsing history is kept. Only visits that were **blocked** are counted.
- No data is sent out. The extension's only file requests are for its own bundled
  lists. Lists are updated by releasing a new version of the extension, not by
  downloading while you browse.

## Why each permission is needed
| Permission | Used for |
|---|---|
| `webRequest`, `webRequestBlocking`, all sites | Looking at each page address as it loads, to decide whether to block it. The address is compared with the lists in memory and then forgotten. |
| `tabs` | Reading the current tab's address for the popup ("block this site"), and catching blocks on sites that change address without reloading. |
| `storage` | Saving your settings locally. |

The add-on declares that it collects no data (`data_collection_permissions: none`).

## Private windows
Firefox needs you to allow the add-on to run in private windows. Until then it
cannot block there. The dashboard shows a notice.

## Limits you should know
Protection modes add waiting time and friction. They do not stop someone who is
determined to disable or remove the extension in Firefox itself.
