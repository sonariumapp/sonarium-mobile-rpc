# sonarium-mobile-rpc

Discord Rich Presence for [Sonarium](https://github.com/sonariumapp/sonarium) on
desktop and Android.

The plugin watches Sonarium playback and the queue, optionally pulls a compact
listening summary from History, maps the current track to a small presence
snapshot, and hands it to the host through the `api.DiscordPresence` capability:

```text
sonarium playback/queue (+ History summary when enabled)
  -> plugin worker (this repo)
  -> api.DiscordPresence.setNowPlaying({
       title, artist, album, artworkUrl, buttons, listeningStats,
       isPlaying, positionSeconds, durationSeconds, startedAt
     })
  -> host RPC guard (permissions: discord-presence, playback, queue, history)
  -> host Discord bridge:
       desktop: existing Discord IPC
       Android: native Discord Social SDK 1.10+ unauthenticated Rich Presence
                (build-gated; not in 1.0.7 yet)
  -> Discord app on desktop or Android
```

The host owns the Discord session: on Android it calls `SetApplicationId`,
`UpdateRichPresence` and `ClearRichPresence` through the Discord Social SDK
unauthenticated flow; on desktop it uses the existing Discord IPC transport
when Discord is running. There is no `Connect()`, no OAuth and no user token.
The host application id comes from the core setting
`integrations.discord.applicationId` (default `1038970224050962582`, configurable
in Sonarium **Preferences → Integrations**) and is only exposed through
`getStatus().applicationId`; this plugin cannot set or override it.

A plain JavaScript worker plugin cannot open a Discord IPC socket or call the
Android Discord SDK, so this plugin does nothing on its own. It needs a
Sonarium build that exposes the host side. [HOST_CONTRACT.md](./HOST_CONTRACT.md)
is the exact contract.

## compatibility

| Discord client | support |
| --- | --- |
| Official Discord (desktop and Android) | **supported** by this plugin through the host's `api.DiscordPresence` (desktop Discord IPC; Android Discord Social SDK 1.10+ unauthenticated Rich Presence) |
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

- **Sonarium** with the `api.DiscordPresence` host capability and the
  `discord-presence` permission. This plugin also declares `playback`, `queue`
  and `history` for the state reads and listening summary it uses.
- **Desktop:** a Sonarium desktop build that exposes `api.DiscordPresence`, with
  the official Discord app running on the same machine (host uses existing
  Discord IPC).
- **Android:** a Sonarium Android build that exposes `api.DiscordPresence` and
  was built with the native Android Discord bridge. The native bridge is
  build-gated; mainline 1.0.7 does not include it yet. Discord for Android must
  be installed and signed in, with activity sharing / Rich Presence enabled for
  the host's application.
- The host's Discord application id (configured in Sonarium **Preferences →
  Integrations** as `integrations.discord.applicationId`; default
  `1038970224050962582`). The plugin never sees/sets it beyond displaying the
  value reported by `getStatus()`.

### supported sonarium versions

| Sonarium build | Discord Rich Presence |
| --- | --- |
| 1.0.7 and older | loads safely and shows `Unavailable — host build does not include Discord RPC support.` |
| desktop build that ships `api.DiscordPresence` | supported when Discord is running (existing Discord IPC) |
| Android build that ships `api.DiscordPresence` + native Android bridge | supported (native SDK is build-gated; not in 1.0.7 yet) |
| Android build without the native bridge | shows `Unavailable — host build does not include Discord RPC support.` (with the host reason) |

On an unsupported host build the plugin still registers its settings and shows
the diagnostic status, so it is clear why nothing is shared. It does not crash,
subscribe to playback or call any missing API.

Platforms: **desktop and Android** (`"platforms": ["desktop", "android"]`). On
both platforms the host owns the native/desktop Discord transport.

## setup

1. Install and enable **Discord Rich Presence** from the Sonarium plugin store
   (once the host capability and registry entry exist) or load this folder with
   the desktop dev plugin flow.
2. Open Sonarium settings. The plugin adds these fields under the **Plugins**
   group:
   - **Share listening activity on Discord** — toggle, **off by default**.
   - **Discord Rich Presence status** — read-only diagnostic.
   - **Discord Rich Presence endpoint** — read-only host/connection/application
     id diagnostic, including informational `ownerPluginId` when another plugin
     currently owns presence.
   - **Share listening stats** — toggle, **on by default**; adds a compact
     History summary when History is available. Errors are ignored silently.
   - **Presence button label** — first link button label (max 32 chars), default
     `Get Sonarium`.
   - **Presence button URL** — first link button http(s) URL (max 512 chars),
     default `https://sonariumapp.github.io/`. Leave empty to hide the button.
   - **Second presence button label** / **Second presence button URL** —
     optional second button; an empty URL hides it.
3. Turn the toggle on and start playing. The status field changes between
   `Ready — waiting for playback.`, `Active — sharing playback on Discord.`
   and `Paused — showing a fixed elapsed/remaining time.`.
4. Change buttons or the stats toggle while enabled: the plugin re-syncs and
   updates Discord presence. Invalid button URLs are filtered instead of
   failing the update.
5. Turn the toggle off, disable the plugin or unload it to clear presence (the
   host only clears when this plugin is the current owner; otherwise it is a
   no-op). With last-writer-wins hosting, another authorized plugin can replace
   the presence at any time and becomes `ownerPluginId`.

To change the Discord application id, use Sonarium **Preferences →
Integrations** (`integrations.discord.applicationId`). The plugin does not
create or override it.

### status values

| status | meaning |
| --- | --- |
| `Unavailable — host build does not include Discord RPC support.` | `api.DiscordPresence` is missing, or `getStatus()` returned `available: false` / threw. |
| `Off — enable above to share listening activity on Discord.` | host supports it, toggle is off. |
| `Ready — waiting for playback.` | enabled, nothing is currently being shared. |
| `Active — sharing playback on Discord.` | a playing snapshot was accepted by the host. |
| `Paused — showing a fixed elapsed/remaining time.` | a paused snapshot was accepted; the host renders a fixed elapsed/remaining readout in the Discord state line. |
| `Error — <message>` | the host rejected a call; the error is shown until the next success. Legacy `discord-presence-owned` rejections are treated as informational and never shown as errors. |
| `Off — plugin is disabled.` | the plugin was disabled or unloaded. |

The endpoint field shows what the host reports: endpoint or bridge kind,
application id, connection state, and informational `owned by <pluginId>` when
another plugin currently owns presence. With the current last-writer-wins host
the plugin publishes normally on the next sync rather than showing an ownership
error.

### behaviour

- enabled: `api.DiscordPresence.setNowPlaying(snapshot)` on play, toggle to
  paused/playing, seek, track change, duration/artwork/button/stats changes and
  when `Share listening stats` changes.
- snapshot fields: title, artist, optional album, `isPlaying`,
  `positionSeconds`, `durationSeconds`, `startedAt` while playing;
  `artworkUrl` when the current track has a valid public http(s) artwork URL
  (invalid/local URLs are omitted, never fatal); up to two `buttons` from the
  button settings (labels capped at 32 chars, http(s) URLs capped at 512 chars,
  invalid URLs filtered, empty URL hides a button); and
  `listeningStats.summary` from `api.History.getSummary('all', 1)` (first line
  after the colon, capped at 64 chars) while `Share listening stats` is on.
  `trackUrl` is supported by the host contract but this plugin does not
  currently configure or send one.
- paused: sends `isPlaying: false`, `positionSeconds` and `durationSeconds`
  without `startedAt`; the host renders a fixed elapsed/remaining time in the
  Discord state line (Discord timestamps advance on their own, so they are not
  used for paused presence).
- stopped or no current item: `api.DiscordPresence.clear()`.
- History stats errors, missing `api.History` or empty summaries are ignored
  silently; presence and status are unaffected.
- natural playback ticks are coalesced and deduplicated in the plugin; the host
  still owns rate limiting.
- failing host calls never throw out of the plugin; a failed set is retried on
  the next real state change, with a 15 second minimum before retrying the
  same presence snapshot. Ownership rejection codes from older hosts are
  informational and not shown as errors.
- ownership is last-writer-wins on the host: any authorized plugin can publish
  and becomes `ownerPluginId`; `ownerPluginId` is shown informationally in the
  endpoint diagnostic. `clear()` only clears when the caller is the current
  owner and is otherwise a no-op.
- toggling the setting off, disabling the plugin and unloading it all
  unsubscribe playback/queue/settings listeners and clear presence when owner.

## privacy

- **No Discord token, no OAuth, no login, no `Connect()`.** The plugin never
  talks to Discord or requests credentials.
- **No network calls from the plugin.** It does not call `fetch`,
  `XMLHttpRequest`, `WebSocket`, `api.Http`, Tauri or Android bridges. It only
  calls the host's `api.DiscordPresence`, `api.Playback`, `api.Queue`,
  `api.History` and `api.Settings` RPC shims.
- **What leaves the plugin:** title, artist, optional album, `isPlaying`,
  position and duration in seconds, a `startedAt` Unix timestamp while playing,
  optional public http(s) `artworkUrl` from the track metadata, up to two
  button labels/URLs from plugin settings, and an optional compact
  `listeningStats.summary` derived from History. `trackUrl` is not sent. The
  host validates it and passes it to the Discord transport.
- **History:** when `Share listening stats` is on, the plugin calls
  `api.History.getSummary('all', 1)` and sends only the compact summary string
  (max 64 chars). It does not send history entries, titles, artists or totals
  beyond that summary; errors are swallowed.
- **Settings:** only plugin-scoped settings
  (`plugin.sonarium-plugin-mobile-rpc.*`) exist. The plugin declares
  `discord-presence`, `playback`, `queue` and `history`; it does not declare
  `network`, `storage`, `credentials` or any other grant.

## limitations

- Needs a Sonarium build that exposes `api.DiscordPresence`: desktop builds use
  existing Discord IPC and require Discord to be running; Android support is
  build-gated on the native Discord Social SDK bridge and is not in 1.0.7 yet.
- Album artwork requires a public HTTP/HTTPS artwork URL in track metadata.
  Local-file artwork (`file:` paths) and invalid URLs are omitted; there is no
  local-file artwork upload. Gradients/placeholders are not generated.
- Listening stats depend on Sonarium History being available and non-empty;
  failures are silently ignored. Only a 64-char summary is sent; the host
  contract's numeric `totalPlays`/`artistPlays` fields are not populated by this
  plugin.
- Clickable track links (`trackUrl`) and custom buttons beyond two are not
  configurable here. Buttons must be http(s) URLs; invalid settings are
  dropped.
- Paused presence shows a fixed elapsed/remaining readout generated by the host;
  it does not advance while paused.
- Ownership is last-writer-wins: another plugin can overwrite the presence and
  become the owner. The host only clears presence when the caller is the current
  owner; another plugin's presence is left alone.
- The host owns the Discord application id and native/desktop configuration; the
  plugin cannot choose or override them.
- The renderer/worker has no direct Discord access by design. Modded Discord
  clients (Aliucord, Raincord, Valenced, Unbound) are not reachable through
  `api.DiscordPresence`; see [COMPATIBILITY.md](./COMPATIBILITY.md) and the
  optional companion scaffolds in `integrations/`.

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
dist/sonarium-plugin-mobile-rpc/0.1.1/index.js
dist/sonarium-plugin-mobile-rpc/0.1.1/plugin.zip   # package.json + index.js (+ assets/)
```

It prints the zip SHA-256. The zip's `package.json` has `"main": "index.js"`;
the repo manifest keeps `"main": "src/index.ts"` for source builds. `dist/` is
checked in like the community registry's built output so the current zip can be
downloaded directly. Re-run `npm run build` after changing `src/`.

The tests cover metadata mapping, artwork URL filtering, button/stats
normalization and settings updates, pause/resume/stop transitions, seek
coalescing, missing host API and unavailable/throwing `getStatus()`, failing
host calls and backoff, legacy ownership rejection handling, cleanup on setting
off/disable/unload, and static checks that the source has no network or native
escape hatches.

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
warnings. `history` is already in the legacy set.

## license

AGPL-3.0-only. See [LICENSE](./LICENSE). The reference scaffolds under
`integrations/` are original code under the same license; do not copy
incompatible code (Aliucord/Rain managers, Rain's MPL-licensed sources, or
other projects' code) into this repository. See
[COMPATIBILITY.md](./COMPATIBILITY.md).
