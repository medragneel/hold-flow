# Third-party notices

## Blocklist data
Bundled in `public/blocklists/` (see `docs/blocklists.md`, `lists/sources.json`):

- **The Block List Project** (https://github.com/blocklistproject/Lists): Porn,
  Gambling, Facebook, Twitter and TikTok lists. Released under the Unlicense
  (public domain). The lists are filtered, merged and reduced to a compact format.

No other community list is bundled. StevenBlack hosts (MIT) and HaGeZi (GPL-3.0)
were reviewed and are not included.

## Code in the packaged extension
| Package | Version | License |
|---|---|---|
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| scheduler | 0.28.0 | MIT |

Build tools (WXT, Vite, Tailwind CSS, TypeScript, Vitest) are not shipped in the
package. Their licenses are in `package-lock.json` and in each package.

HOLDFLOW's own license is chosen by its owner and is not set in this repository.
