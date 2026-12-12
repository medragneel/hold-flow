# Architecture

- `entrypoints/` popup, dashboard, onboarding, blocked page, background script.
- `src/core/controller.ts` all behaviour. It takes storage and a file reader as
  arguments, so it runs in tests with no browser. Writes go through one queue;
  memory only changes after storage succeeded.
- `src/core/matcher.ts` domain set (walks up the host name) plus path rules.
- `src/core/state.ts` versioned storage (now v8) and migrations. Unknown
  versions throw, so data is never overwritten.
- `src/features/*` blocklists (loader, parser, updater), allowlist, protection,
  focus, schedule, stats.
- `src/services/messages.ts` the only messages the background accepts, each
  validated by hand; the sender must be this extension.
- `scripts/` list update and check. `lists/` inputs. `public/blocklists/` output.

## Decisions
- Firefox, Manifest V2: blocking `webRequest` is only available that way.
- No backend, no remote data, no analytics.
- Time features are computed from timestamps, so they survive restarts and sleep.
- Friction rule: anything that weakens protection waits, anything that
  strengthens it is instant.

## Storage versions
v1 BlockX keys, v2 to v8 HOLDFLOW. The BlockX keys are read but never deleted.
