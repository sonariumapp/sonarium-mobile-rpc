# Raincord companion reference (built-in plugin, upstream PR only)

Raincord (`codeberg.org/raincord/rain`) is a Discord Android client mod with
built-in plugins. Its existing `richpresence` and `multiscrobbler` plugins
share presence by dispatching Discord's internal Flux action
`LOCAL_ACTIVITY_UPDATE` (via `FluxDispatcher` / Metro). Rain has **no
third-party plugin loader**: a plugin must be compiled into the Rain bundle and
merged upstream (PR to `raincord/rain`). The main Sonarium plugin cannot install
into Rain or talk to its internals.

Rain also exposes an outbound debugger eval WebSocket. **Do not use it as a
presence API** or as a way to inject this plugin; it is a development/debugging
transport, not a supported integration surface. This scaffold does not touch
it.

## files

| file | purpose |
| --- | --- |
| `src/plugins/richpresence-bridge/index.ts` | Reference built-in Rain plugin: polls the Sonarium loopback bridge, dispatches `LOCAL_ACTIVITY_UPDATE` via `FluxDispatcher`, resolves assets best-effort with `findByProps("getAssetIds", "fetchAssetIds")` |

It is meant to be dropped into Rain's `src/plugins/richpresence-bridge/` in a
fork and submitted as an upstream PR after following Rain's plugin build and
settings conventions. Rain's build discovers plugins under `src/plugins/`;
check current Rain contribution docs before opening a PR. It is **not built,
tested on a device, or upstreamed**.

The plugin imports `../../../../shared/sonarium-bridge.js`. When copying into
Rain, move/copy `integrations/shared/sonarium-bridge.js` and
`sonarium-bridge.d.ts` to a bundled Rain source location and fix the import.
Do not copy Rain's existing `richpresence` or `multiscrobbler` source into this
repo; write original code as this scaffold does.

## behavior

- Default bridge URL `http://127.0.0.1:38471` and placeholder application id
  `"0"` live in the plugin's `createPluginStore("sonariumBridge", ...)` store
  (`bridgeUrl`, `applicationId`). Wire a Rain settings UI or change the
  defaults before shipping; changing the values at runtime takes effect when
  the plugin restarts because the poller reads them in `start()`.
- Polls `GET /api/v1/presence` immediately and every ~16 s, dispatching only on
  activity changes; natural ticks are ignored.
- Paused has no timestamps; stopped/invalid/unreachable/disable dispatches
  `activity: null` once if an activity was shown.
- Uses `pid: 1608` and `socketId: "SonariumBridge@Rain"` on
  `LOCAL_ACTIVITY_UPDATE`, matching the shape of Rain's built-in rich presence
  plugin. Asset lookup is best-effort and failures omit `assets`.
- No OAuth, Discord user token, account token, or debugger/eval WebSocket.

## licensing caveats

Rain's repository has a license discrepancy to flag upstream: its `LICENSE`
file is **MPL-2.0**, while `package.json` declares `"license":
"BSD-3-Clause"`. Rain's manager/loader projects are OSL-3.0. This scaffold is
original code licensed AGPL-3.0-only like the rest of this repository. MPL-2.0
is file-level copyleft and lists AGPL-3.0 as a secondary license; whether and
how an AGPL-3.0-only file can be contributed to Rain must be confirmed with
Rain's maintainers before opening a PR (or the file can be relicensed by its
copyright holder for that contribution). Do not copy MPL/OSL code from Rain or
its managers.

Modded clients violate Discord's Terms of Service; use at your own risk.
Mobile limitation: Discord only publishes activity while open/foregrounded.
Not affiliated with or endorsed by Raincord.
