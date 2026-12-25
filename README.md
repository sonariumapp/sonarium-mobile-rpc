# sonarium-mobile-rpc

Discord Rich Presence for [Sonarium](https://github.com/sonariumapp/sonarium) on
Android.

The plugin watches Sonarium playback and the queue, maps the current track to a
small presence snapshot, and hands it to the host through the
`api.DiscordPresence` capability:

```text
sonarium playback/queue
  -> plugin worker (this repo)
  -> api.DiscordPresence.setNowPlaying({ title, artist, album, isPlaying, ... })
  -> host RPC guard (permission: discord-presence)
  -> native Android Discord Social SDK 1.10+ -> Discord app
```

The host owns the native Discord session: it calls `SetApplicationId`,
`UpdateRichPresence` and `ClearRichPresence` through the Discord Social SDK
unauthenticated flow. There is no `Connect()`, no OAuth and no user token.

A plain JavaScript worker plugin cannot open a Discord IPC socket or call the
Android Discord SDK, so this plugin does nothing on its own. It needs a
Sonarium build that exposes the host side. [HOST_CONTRACT.md](./HOST_CONTRACT.md)
is the exact contract.

## compatibility

| Discord client | support |
| --- | --- |
| Official Discord for Android (`com.discord`), installed and signed in | **supported** by this plugin through the host's `api.DiscordPresence` / Discord Social SDK 1.10+ unauthenticated Rich Presence |
| Aliucord / Aliucord Manager | not supported; installer/patcher only, no presence API |
| Raincord | not supported by this plugin; built-in plugin upstream scaffold only |
| Valenced | not supported by this plugin; separate external plugin scaffold only |
| Unbound | not supported by this plugin; separate addon scaffold only |

Modded clients cannot be reached from a Sonarium worker plugin: they run in a
different app package or replace Discord's client bundle and inject presence
through Discord's internal `LOCAL_ACTIVITY_UPDATE` Flux action. The optional
companion scaffolds under [`integrations/`](./integrations/) target those
clients with a separate, opt-in **Sonarium local now-playing bridge**
(`GET http://127.0.0.1:38471/api/v1/presence`; proposed contract in
[`integrations/LOCAL_BRIDGE.md`](./integrations/LOCAL_BRIDGE.md)). They are
**not bundled into `plugin.zip`, not loaded or enabled by this plugin, and not
published or verified**. The main plugin itself still makes no network calls
and does not start a bridge.

See [COMPATIBILITY.md](./COMPATIBILITY.md) for the exact matrix, required host
capabilities, licensing discrepancies (OSL/MPL/GPL/AGPL) and the ToS caveat
that modded Discord clients violate Discord's Terms of Service.

## requirements

- **Sonarium for Android** with the `api.DiscordPresence` host capability and
  the `discord-presence` permission. Mainline 1.0.7 does not include it yet;
  see [supported sonarium versions](#supported-sonarium-versions).
- **Discord for Android** installed and signed in on the same device, with
  activity sharing / Rich Presence enabled for the application the host uses.
- The host's Discord application id (owned and configured by the host; the
  plugin never sees or sets it).

### supported sonarium versions

| Sonarium for Android | Discord Rich Presence |
| --- | --- |
| 1.0.7 and older | loads safely and shows `Unavailable — host build does not include Discord RPC support.` |
| first build that ships `api.DiscordPresence` (see [HOST_CONTRACT.md](./HOST_CONTRACT.md)) | supported |

On an unsupported host build the plugin still registers its settings and shows
the diagnostic status, so it is clear why nothing is shared. It does not crash,
subscribe to playback or call any missing API.

Platforms: **Android only** (`"platforms": ["android"]`). The desktop Discord
integration is separate and stays in the desktop app.

## setup

1. Install and enable **Discord Rich Presence** from the Sonarium plugin store
   (once the host capability and registry entry exist) or load this folder with
   the desktop dev plugin flow.
2. Open Sonarium settings. The plugin adds three fields under the **Plugins**
   group:
   - **Share listening activity on Discord** — toggle, **off by default**.
   - **Discord Rich Presence status** — read-only diagnostic.
   - **Discord Rich Presence endpoint** — read-only host/connection diagnostic.
3. Turn the toggle on and start playing. The status field changes between
   `Ready — waiting for playback.`, `Active — sharing playback on Discord.`
   and `Paused — Discord presence is held without a timer.`.
4. Turn the toggle off, disable the plugin or unload it to clear the presence.

### status values

| status | meaning |
| --- | --- |
| `Unavailable — host build does not include Discord RPC support.` | `api.DiscordPresence` is missing, or `getStatus()` returned `available: false` / threw. |
| `Off — enable above to share listening activity on Discord.` | host supports it, toggle is off. |
| `Ready — waiting for playback.` | enabled, nothing is currently being shared. |
| `Active — sharing playback on Discord.` | a playing snapshot was accepted by the host. |
| `Paused — Discord presence is held without a timer.` | a paused snapshot was accepted. |
| `Error — <message>` | the host rejected a call; the error is shown until the next success. |
| `Off — plugin is disabled.` | the plugin was disabled or unloaded. |

The endpoint field shows what the host reports: transport endpoint, application
id, connection state and whether another plugin currently owns presence.

### behaviour

- enabled: `api.DiscordPresence.setNowPlaying(snapshot)` on play, toggle to
  paused/playing, seek, track change and duration becoming known.
- paused: sends `isPlaying: false` without `startedAt`, so no timer runs.
- stopped or no current item: `api.DiscordPresence.clear()`.
- natural playback ticks are coalesced and deduplicated in the plugin; the host
  still owns rate limiting.
- failing host calls never throw out of the plugin; a failed set is retried on
  the next real state change, with a 15 second minimum before retrying the
  same presence snapshot.
- toggling the setting off, disabling the plugin and unloading it all
  unsubscribe playback/queue/settings listeners and clear presence.

## privacy

- **No Discord token, no OAuth, no login.** The plugin never talks to Discord or
  requests credentials.
- **No network calls from the plugin.** It does not call `fetch`,
  `XMLHttpRequest`, `WebSocket`, `api.Http`, Tauri or Android bridges. It only
  calls the host's `api.DiscordPresence`, `api.Playback`, `api.Queue` and
  `api.Settings` RPC shims.
- **What leaves the plugin:** title, artist, optional album, `isPlaying`,
  position and duration in seconds, and a `startedAt` Unix timestamp while
  playing. The host validates it and passes it to the Discord Social SDK.
- **Settings:** only plugin-scoped settings
  (`plugin.sonarium-plugin-mobile-rpc.*`) exist. The plugin declares
  `discord-presence`, `playback` and `queue`; it does not declare `network`,
  `storage`, `credentials` or any other grant.

## limitations

- Needs a Sonarium Android build with native Discord RPC support. Until that
  ships, the plugin is inert and reports the unsupported status.
- Android only. The renderer/worker has no direct Discord access by design.
- Paused presence has no elapsed/remaining timer because Discord timestamps
  advance on their own; only playing snapshots carry timestamps.
- No album artwork, buttons or listening-history stats. The contract only
  carries text metadata and playback times.
- The host enforces one presence owner at a time. If another plugin owns
  presence, this plugin shows an error instead of fighting over it.
- The host owns the Discord application id and native configuration; the plugin
  cannot choose or override them.
- Modded Discord clients (Aliucord, Raincord, Valenced, Unbound) are not
  reachable through `api.DiscordPresence`. Optional companion scaffolds under
  `integrations/` use a separate localhost bridge and in-client
  `LOCAL_ACTIVITY_UPDATE` dispatch; see [COMPATIBILITY.md](./COMPATIBILITY.md)
  and [integrations/LOCAL_BRIDGE.md](./integrations/LOCAL_BRIDGE.md).

## development

Requires Node.js 22.12+ (or 24+) and npm.

```sh
npm install
npm run type-check
npm test
npm run build
```

`npm run build` validates the manifest, scans the source and bundle for
forbidden APIs, bundles `src/index.ts` with esbuild (CommonJS, ES2022, browser
platform, SDK/React external), and writes the community-plugin layout:

```text
dist/sonarium-plugin-mobile-rpc/0.1.0/index.js
dist/sonarium-plugin-mobile-rpc/0.1.0/plugin.zip   # package.json + index.js (+ assets/)
```

It prints the zip SHA-256. The zip's `package.json` has `"main": "index.js"`;
the repo manifest keeps `"main": "src/index.ts"` for source builds. `dist/` is
checked in like the community registry's built output so the current zip can be
downloaded directly. Re-run `npm run build` after changing `src/`.

The tests cover metadata mapping, pause/resume/stop transitions, seek
coalescing, missing host API and unavailable/throwing `getStatus()`, failing
host calls and backoff, cleanup on setting off/disable/unload, and static checks
that the source has no network or native escape hatches.

### submitting to the registry

The manifest and output layout match
[sonarium-community-plugins](https://github.com/sonariumapp/sonarium-community-plugins)
submissions (`ID` regex, AGPL license, `main` entry, esbuild CJS bundle,
deterministic fflate zip, zip under 2 MB), with one caveat: that validator's
permission allowlist currently only accepts the legacy set
(`network`, `library`, `history`, `favorites`, `playlists`, `downloads`,
`storage`, `credentials`, `shell`, `none`). It needs `discord-presence`,
`playback` and `queue` added (and the app's `CAPABILITIES` /
`getUnknownPermissions` updated) before a submission passes validation without
warnings.

## license

AGPL-3.0-only. See [LICENSE](./LICENSE). The reference scaffolds under
`integrations/` are original code under the same license; do not copy
incompatible code (Aliucord/Rain managers, Rain's MPL-licensed sources, or
other projects' code) into this repository. See
[COMPATIBILITY.md](./COMPATIBILITY.md).
