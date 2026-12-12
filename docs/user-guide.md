# HOLDFLOW user guide

HOLDFLOW blocks the websites you choose, makes impulsive changes harder, and shows
how you are doing. Everything stays on your computer.

## First run
A short setup asks which categories to block, how much friction you want, and an
optional goal that is shown when a page is blocked. Adult content is on by default.
Change any of it later.

## The popup
Click the toolbar icon to see whether the current site is blocked, block the
site or just this page, and see today's blocked count, your protection mode and
any running focus session.

## Dashboard pages
- **Overview**: what is protecting you now, and your totals.
- **Blocklists**: turn categories on or off, see where each list comes from,
  search every list, import or export.
- **My sites**: sites and pages you added. A page rule (`youtube.com/shorts`)
  blocks that page and what is under it, not the whole site.
- **Focus**: start 25, 45 or 60 minutes, or your own length. Pick the categories
  to block for the session. Sessions can be paused.
- **Schedules**: block categories on chosen days and hours, for example social
  media 09:00 to 17:00 on weekdays. A window that ends before it starts (22:00
  to 06:00) runs past midnight. Times follow your computer's clock.
- **Progress**: blocked attempts, focus time, streak, goals. Fewer blocks is not
  a score.
- **Exceptions**: allow a site that a list blocks by mistake.
- **Settings**: protection mode, waiting time, your goal, your data.

## Protection modes
| Mode | Turning protection off |
|---|---|
| Normal | Immediate. |
| Protected | Waits for your delay (default 30 minutes), then needs confirmation. You can cancel while it waits. |
| Strict | As Protected, and during a focus session nothing can be unblocked, paused or ended early. |

Adding blocks, schedules and categories is always immediate. Only changes that
weaken protection wait.

Protection modes add friction. They do not stop you from disabling or removing
the extension in Firefox. That is intentional: you stay in control.

## Private windows
Firefox must allow HOLDFLOW in private windows for it to block there. If it is
not allowed, the dashboard says so: open `about:addons`, choose HOLDFLOW, and set
"Run in Private Windows" to Allow.

## Import and export
Import accepts a list of sites, `hosts` lines or `||site^` rules, up to 2 MB or
20,000 entries. Lines it cannot use are reported with the line number and reason.
Export gives a plain text list of your own sites.

## Your data
See `docs/privacy.md`. Progress > Delete statistics removes statistics; removing
the extension removes everything.

## If something is blocked by mistake
Add it under Exceptions. To fix it for everyone, send the site name to the maintainer so it can go
into `lists/allow.txt`.
