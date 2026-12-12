# Release notes

## 1.0.0

HOLDFLOW is the new name and a full rebuild of BlockX. It updates BlockX in
place and keeps your sites, counter and pending removals (see `docs/migration.md`).

### New
- **Categories**: adult, social media, video and streaming, gaming, gambling,
  shopping, forums, news. Each can be turned on or off. Adult content is on by
  default.
- **Community lists**: about 1.28 million sites from The Block List Project, with
  source and license shown in the app. A weekly reviewed update process keeps
  them current; nothing is downloaded while you browse.
- **Exceptions** for sites a list blocks by mistake.
- **Protection modes**: Normal, Protected (wait before weakening protection) and
  Strict (locked during focus sessions).
- **Focus sessions** (25, 45, 60 minutes or your own), with pause.
- **Schedules** by day and time, including overnight windows.
- **Progress**: daily and weekly figures, streak, focus goals, retention controls
  and one-click deletion.
- **Calmer blocked page** with your goal and a breathing exercise.
- **Setup** on first run, popup and dashboard in light and dark themes.
- Import of plain lists, `hosts` files and `||site^` rules with clear errors.

### Fixed from BlockX
- A page rule ignored the part after `?`, so blocking one video blocked every
  video. Rules are now exact, and `/user` no longer matches `/username`.
- Pages that loaded before the lists were ready at startup were not checked.
- Single-page sites that change address without reloading were not checked.
- Images, scripts and other page parts were redirected to the blocked page; only
  the page you navigate to is redirected now.

### Good to know
- Desktop Firefox 140 or newer. Allow the add-on in private windows to block there.
- Protection modes add friction; they cannot stop you removing the add-on.
- Statistics are stored only in the browser (see `docs/privacy.md`).
- Streaming, gaming, shopping, forums and news have short hand-picked lists.
