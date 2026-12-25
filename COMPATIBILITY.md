# Discord client compatibility

This repository ships one Sonarium worker plugin (`sonarium-plugin-mobile-rpc`)
and a set of **separate, optional companion scaffolds** in
[`integrations/`](./integrations/). The worker plugin itself only supports the
official Discord app on desktop and Android through the host's
`api.DiscordPresence` capability. The companion scaffolds are not part of `plugin.zip`, are not
loaded or enabled by the main plugin, and are not published anywhere.

Research snapshot: 2026-12-25. Client mods change quickly; verify API names,
versions and licenses upstream before building or shipping anything.

## compatibility matrix

| Discord client | What it is | Presence mechanism | Main plugin (`api.DiscordPresence`) | Companion integration in this repo | License / caveats |
| --- | --- | --- | --- | --- | --- |
| **Official Discord (desktop and Android)** | Official desktop client or Android `com.discord` app, running/signed in | Desktop: host uses existing Discord IPC. Android: host uses native Discord Social SDK 1.10+ unauthenticated Rich Presence (build-gated; not in 1.0.7 yet) | **Supported** when the Sonarium host build exposes `api.DiscordPresence` and the `discord-presence` permission | None needed; use the main plugin | Official path. No OAuth, user token or `Connect()`. Host application id comes from Sonarium Preferences → Integrations (`integrations.discord.applicationId`). Respect Discord's terms and the host's rate limits. |
| **Aliucord / Aliucord Manager** | Manager is an installer/patcher for Aliucord (Discord 126.21); Aliucord is a patched Discord client | No public presence/RPC API for another app; Manager itself has no RPC or presence facility | **Not supported** — the host SDK talks to official Discord, not Aliucord's package/process | None possible; see [`integrations/aliucord/README.md`](./integrations/aliucord/README.md) | Aliucord Manager is OSL-3.0, which is incompatible with this repo's AGPL-3.0-only code. Do not copy its code. |
| **Raincord** (`codeberg.org/raincord/rain`) | Discord Android client mod with built-in plugins | Built-in `richpresence` / `multiscrobbler` plugins dispatch Discord's internal Flux event `LOCAL_ACTIVITY_UPDATE` | **Not supported** — different client package/bundle; no external RPC endpoint | Reference plugin scaffold in [`integrations/raincord/`](./integrations/raincord/README.md). No third-party plugin loader: it must be compiled into the Rain bundle and accepted upstream (PR). | `LICENSE` is MPL-2.0 while `package.json` says `BSD-3-Clause` — flag this discrepancy upstream. Manager/loaders are OSL-3.0. Do **not** use Rain's outbound debugger eval WebSocket as a presence API, and do not copy `richpresence`/`multiscrobbler` code. |
| **Valenced** (`github.com/Valenced/Valenced`) | Discord Android client mod; unrooted install is package `app.valenced`, rooted builds hook official `com.discord` | In-client external JavaScript plugin SDK (manifest format 1) can dispatch `LOCAL_ACTIVITY_UPDATE` via `@valenced/discord/common/flux` `Dispatcher` | **Not supported** — different package/injected bundle; no public presence API | External JS plugin scaffold in [`integrations/valenced/`](./integrations/valenced/README.md). Polls the loopback bridge and dispatches `LOCAL_ACTIVITY_UPDATE`. | Main/bundle GPL-3.0, patches AGPL-3.0; plugin docs say plugins may use any license. There is **no plugin permission sandbox**: users must trust the plugin. Confirm license with maintainers before publishing. |
| **Unbound** (`https://unbound.rip`, `marioparaschiv/unbound`) | Discord mobile client mod/loader for official Discord, with addons built via `@unbound-app/cli` / `@unbound-app/api` | Addons dispatch `flux.dispatch({ type: 'LOCAL_ACTIVITY_UPDATE', activity, socketId })`; `activity: null` clears. Needs the `LocalActivity` store and best-effort asset resolution via `metro.findByProps('fetchAssetIds', 'getAssetIds')` | **Not supported** — no public presence HTTP endpoint (the public API at `https://unbound.rip/api/v1/openapi.json` is marketplace/catalog only) | Addon scaffold in [`integrations/unbound/`](./integrations/unbound/README.md). Polls the loopback bridge, dispatches only on changes, clears with `null`. | Unbound is GPL-3.0; this repo is AGPL-3.0-only. The scaffolds here are original AGPL-3.0-only code; confirm with Unbound maintainers before submitting to the marketplace, and never add the `account-token` permission. |

## what the host must provide

1. **Official path (main plugin):** a Sonarium desktop or Android build
   exposing `api.DiscordPresence` with `getStatus`, `setNowPlaying`, `clear`,
   guarded by the `discord-presence` permission (plus `playback`, `queue` and
   `history` used by the plugin). Desktop uses existing Discord IPC with
   Discord running; Android uses the build-gated Discord Social SDK 1.10+
   unauthenticated Rich Presence against the official Discord app (not in
   1.0.7 yet). Host is last-writer-wins and `clear()` only clears the current
   owner; the host application id is configured in Sonarium Preferences →
   Integrations. See [HOST_CONTRACT.md](./HOST_CONTRACT.md).
2. **Modded-client path (companion integrations only):** the host must also
   expose an **opt-in loopback HTTP bridge** that reports Sonarium's now-playing
   state as JSON at `GET /api/v1/presence` (default
   `http://127.0.0.1:38471`). The companion plugin/addon runs inside the modded
   Discord client, polls that localhost URL about every 16 seconds, and
   dispatches Discord's internal `LOCAL_ACTIVITY_UPDATE` action itself.

The loopback bridge is a **proposed companion contract**, documented in
[`integrations/LOCAL_BRIDGE.md`](./integrations/LOCAL_BRIDGE.md). It is not
part of `api.DiscordPresence`, is not implemented by this repository, and the
main plugin does not start it, call it, or declare a `network` permission. A
host build is free to leave it out; the companions then show nothing.

## why there is no direct in-plugin support

- A Sonarium worker plugin only has the RPC shims the host exposes. It cannot
  open a Discord IPC socket, call the Android Social SDK, or reach into another
  Android app's React Native/Flux internals. The official path is deliberately
  host-native, with no network access from the plugin.
- Aliucord Manager is only an installer/patcher and exposes no presence API.
- Raincord has no third-party plugin loader. Its built-in plugins are compiled
  into the Rain bundle, so any bridge plugin must go through an upstream PR.
- Valenced external plugins and Unbound addons run *inside* their Discord
  client mod (different app package on unrooted Valenced, patched official app
  for Unbound/rooted Valenced). They inject presence by dispatching
  `LOCAL_ACTIVITY_UPDATE` on the client's internal Flux dispatcher. No external
  OAuth/token API exists for this.
- None of the scaffolds uses OAuth, a Discord user token, the Unbound
  `account-token` permission, Rain's debugger eval WebSocket, or a Valenced
  DevTools/eval socket. Do not add those as a shortcut.

## privacy and mobile limitations for companion integrations

- The companion reads only `http://127.0.0.1:<port>/api/v1/presence`; it sends
  the track title, artist, optional album and playback timings to the Discord
  client's `LOCAL_ACTIVITY_UPDATE`. There is no remote bridge and no credential.
- The host bridge must bind to `127.0.0.1` only, send `Cache-Control: no-store`,
  and stay off unless the user opts in.
- Android Discord clients generally only publish Rich Presence while the
  Discord client is open and in the foreground. Backgrounding Discord or
  killing Sonarium can leave the last activity stale until the client clears
  it. This is a client limitation and cannot be fixed by the companion.
- Asset resolution is best-effort: if the Discord asset manager cannot resolve
  artwork, the activity is still sent without an image.

## licensing and terms-of-service caveats

- **This repository is AGPL-3.0-only** ([LICENSE](./LICENSE)). The companion
  scaffolds are original code under the same license.
- **Modded Discord clients violate Discord's Terms of Service** and can put
  accounts at risk. Supporting them here is compatibility documentation and
  reference code, not an endorsement. Users choose to run them at their own
  risk.
- **Do not copy code from incompatible projects.** Aliucord Manager/loaders
  (OSL-3.0) must not be copied into this AGPL repo. Rain's own files are
  MPL-2.0 per its `LICENSE` (despite `package.json` saying BSD-3-Clause); its
  `richpresence`/`multiscrobbler` sources are reference reading only. Unbound is
  GPL-3.0 and Valenced is GPL-3.0/AGPL-3.0 with plugin docs allowing any
  license — original scaffold code here can be shared only after confirming
  license compatibility and the upstream project's contribution terms.
- **Not verified against real devices or SDK builds.** The scaffolds under
  `integrations/` were not compiled against `@unbound-app/cli`/`@unbound-app/api`,
  the Valenced plugin CLI/SDK, or the Rain build, and were not published to any
  marketplace or repository. They are reference implementations of the bridge
  contract; expect to adapt import paths and build files for each upstream
  project.
