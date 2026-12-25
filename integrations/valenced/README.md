# Valenced companion scaffold (reference, untested)

Valenced (`github.com/Valenced/Valenced`) is a Discord Android client mod. The
unrooted install is a separate package (`app.valenced`); rooted builds hook the
official `com.discord`. It has an external plugin SDK with manifest format 1
and supports JS-only plugins or JS + native code. Plugins can dispatch
Discord's internal `LOCAL_ACTIVITY_UPDATE` event through
`@valenced/discord/common/flux` (`Dispatcher`), which is how this companion
shares presence. There is no public presence API exposed by Valenced for other
apps, and the main Sonarium plugin cannot reach into it.

This folder is a JS-only external plugin scaffold following the
`valenced-plugin-template` layout (`manifest.json` + `js/index.*`). It polls
the optional Sonarium loopback bridge described in
[`../LOCAL_BRIDGE.md`](../LOCAL_BRIDGE.md). It is **not built, tested on a
device, or published**.

## files

| file | purpose |
| --- | --- |
| `manifest.json` | Valenced external manifest (`format: 1`), dependencies `valenced.api` (`>=1 <2`) and `discord` (`>=358.15`), `dist.script: "index.js"` |
| `js/index.js` | Plugin entry: `start`/`stop`, loopback poller, `Dispatcher.dispatch`, best-effort asset lookup |

The source imports `../../shared/sonarium-bridge.js`. Copy
`integrations/shared/sonarium-bridge.js` and `sonarium-bridge.d.ts` into `js/`
(and update the import) when moving this folder into a standalone Valenced
plugin repo built with `valenced-plugin`.

## behavior

- Polls `GET http://127.0.0.1:38471/api/v1/presence` immediately and every
  ~16 s; dispatches `LOCAL_ACTIVITY_UPDATE` only when the mapped activity
  changes (track, status, duration, asset, or seek > 3 s).
- Paused presence has no timestamps/timer; stopped, invalid, unreachable or
  plugin disable dispatches `activity: null` once if an activity was shown.
- Resolves artwork best-effort via `lookupModule(withProps('fetchAssetIds',
  'getAssetIds'))`; failures omit `assets` and still dispatch.
- Never uses OAuth, a user token, DevTools/eval sockets, or an account token.
  Do not use a Valenced DevTools/eval socket as a presence shortcut.
- The bridge URL and Discord application id are constants at the top of
  `js/index.js` (`APPLICATION_ID` defaults to the `"0"` placeholder). Replace
  them before building, or add a settings component later.

## licenses and security

Valenced main/bundle code is GPL-3.0 and its patches are AGPL-3.0; Valenced
plugin docs say plugins may use any license. This scaffold is original
AGPL-3.0-only code from this repository. Confirm license compatibility and
Valenced repository rules before publishing to a plugin repo.

Valenced has **no plugin permission sandbox**. A published plugin has the same
access as the client bundle; users must review and trust its source. This
scaffold only calls the loopback bridge and Discord's Flux dispatcher, but the
platform does not enforce that.

## caveats

- Reference scaffold only; build tooling (`@valenced/plugin-cli`, SDK types)
  was not installed or run here. Layout follows
  `Valenced/valenced-plugin-template`.
- Mobile limitation: Discord only sends activity while the client is open and
  foregrounded; backgrounding can leave the activity stale until the client
  clears it.
- Valenced supports unrooted (`app.valenced`) and rooted (official package)
  installs; the plugin runs in the Valenced JS bundle either way and does not
  depend on root.
- Not affiliated with or endorsed by Valenced.
