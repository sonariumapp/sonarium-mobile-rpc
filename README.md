# Sonarium Mobile RPC

Discord Rich Presence and Fluxer/Stoat custom status for
[Sonarium](https://github.com/sonariumapp/sonarium) on **Android**. Mobile only:
this plugin is **not for desktop**; Sonarium's existing desktop Discord
integration is separate and not part of this plugin.

The plugin watches Sonarium playback and the queue, maps the current track to
a small presence snapshot, and routes it through independent providers:

```text
sonarium playback/queue (+ History summary when enabled)
  -> plugin worker (Sonarium Mobile RPC)
  -> Discord provider: api.DiscordPresence.setNowPlaying({...})
  -> Fluxer provider: PATCH /v1/users/@me/settings { custom_status: { text } }
  -> Stoat provider:  PATCH /users/@me { status: { text } }
```

- **Discord Rich Presence** is the primary path. The host owns the native
  Android Discord session: it calls `SetApplicationId`, `UpdateRichPresence`
  and `ClearRichPresence` through the Discord Social SDK unauthenticated flow
  against official Discord (`com.discord`). There is no `Connect()`, no OAuth
  and no user token. The host application id comes from the core setting
  `integrations.discord.applicationId` (default `1038970224050962582`,
  configurable in Sonarium **Preferences → Integrations**) and is only exposed
  through `getStatus().applicationId`; this plugin cannot set or override it.
- **Fluxer** and **Stoat** have no Rich Presence/activity API. Their providers
  update an account-wide **custom status** (clearly not Rich Presence) using
  the user's own session token, over the host's `api.Http.fetch` with a
  scoped network permission. Both are off by default.
- A plain JavaScript worker plugin cannot call the Android Discord SDK, so the
  Discord path does nothing without a Sonarium Android build that exposes
  `api.DiscordPresence`. [HOST_CONTRACT.md](./HOST_CONTRACT.md) is the exact
  contract.
- **ORP**: there is no active public Open Rich Presence standard. This plugin
  does **not** advertise full ORP support; see
  [docs/OPEN_RICH_PRESENCE.md](./docs/OPEN_RICH_PRESENCE.md) for the old
  prototype mapping helper.

## compatibility

| Client / service | support |
| --- | --- |
| Official Discord for Android (`com.discord`) | **supported Rich Presence** through the host's `api.DiscordPresence` (Android native Social SDK bridge build-gated; not in 1.0.7 yet) |
| Official Phoenix switched inside the official Discord client (Nitro early access, same `com.discord` package) | **supported Rich Presence** through the same host `api.DiscordPresence` path |
| Side-by-side Phoenix (`com.discord.phoenix`, DiscordPhoenixPatcher / Sunbird) | **not supported**; official Social SDK only binds `com.discord`. Host-side future Binder service work needed; see [integrations/phoenix/README.md](./integrations/phoenix/README.md) |
| Fluxer | **supported custom status** (not Rich Presence, not activities) via the Fluxer provider; off by default |
| Stoat (formerly Revolt) | **supported custom status** (not Rich Presence) via the Stoat provider; off by default |
| Aliucord / Aliucord Manager | not supported; installer/patcher only, no presence API |
| Raincord | not supported by this plugin; built-in plugin upstream scaffold only |
| Valenced | not supported by this plugin; separate external plugin scaffold only |
| Unbound | not supported by this plugin; separate addon scaffold only |
| Open Rich Presence Protocol (ORP) | no active public standard; not advertised as supported; pure legacy-shape helper only (see [docs/OPEN_RICH_PRESENCE.md](./docs/OPEN_RICH_PRESENCE.md)) |

Modded Discord clients cannot be reached from a Sonarium worker plugin: they
run in a different app package or replace Discord's client bundle and inject
presence through Discord's internal `LOCAL_ACTIVITY_UPDATE` Flux action. The
optional companion scaffolds under [`integrations/`](./integrations/) target
those clients with a separate, opt-in **Sonarium local now-playing bridge**
(`GET http://127.0.0.1:38471/api/v1/presence`; proposed contract in
[`integrations/LOCAL_BRIDGE.md`](./integrations/LOCAL_BRIDGE.md)). They are
**not bundled into `plugin.zip`, not loaded or enabled by this plugin, and not
published or verified**.

See [COMPATIBILITY.md](./COMPATIBILITY.md) for the full matrix, provider
capability table, required host capabilities, Phoenix details, licensing
discrepancies (OSL/MPL/GPL/AGPL) and the ToS caveat that modded Discord clients
violate Discord's Terms of Service.

## requirements

- **Android only.** Sonarium Android build with the `api.DiscordPresence` host
  capability and the `discord-presence` permission for the Discord Rich
  Presence path. The plugin also declares `playback`, `queue` and `history`
  for the state reads and optional listening summary.
- **Discord path:** Discord for Android (`com.discord`, including official
  Phoenix switched inside the official client) installed and signed in, plus a
  Sonarium Android build compiled with the native Discord Social SDK bridge.
  The native bridge is build-gated; mainline 1.0.7 does not include it yet.
- **Fluxer / Stoat paths:** the plugin needs the host's `api.Http.fetch`
  capability with the scoped network permission
  `network:fluxer.com,*.fluxer.com,fluxer.app,api.fluxer.app,api.stoat.chat`.
  Fluxer/Stoat are custom-status-only and can be used independently of Discord
  Rich Presence (the Discord host capability may be absent/unavailable).
- **Tokens for Fluxer/Stoat:** only user-entered user session tokens are used.
  See the privacy warning below — they are powerful and stored in plugin
  settings as plaintext.
- The host's Discord application id (configured in Sonarium **Preferences →
  Integrations** as `integrations.discord.applicationId`; default
  `1038970224050962582`). The plugin only displays the value reported by
  `getStatus()`.

### supported sonarium versions

| Sonarium Android build | Discord Rich Presence |
| --- | --- |
| 1.0.7 and older | loads safely and shows `Unavailable — host build does not include Discord RPC support.` |
| Android build with `api.DiscordPresence` + native Discord bridge | supported (native SDK is build-gated; not in 1.0.7 yet) |
| Android build without the native bridge | shows `Unavailable — host build does not include Discord RPC support.` (with the host reason) |

On an unsupported host build the plugin still registers its settings and shows
the diagnostic status; Fluxer/Stoat custom status can still work if the host
exposes `api.Http.fetch` and their toggles are enabled.

## setup

1. Install and enable **Sonarium Mobile RPC** from the Sonarium plugin store
   (once the host capability and registry entry exist) or load this folder with
   the Android dev plugin flow.
2. Open Sonarium settings under **Plugins**:
   - **Discord Rich Presence**
     - **Share listening activity on Discord** — toggle, **off by default**.
     - **Discord Rich Presence status** — read-only diagnostic.
     - **Discord Rich Presence endpoint** — read-only host/connection/application
       id diagnostic, including informational `ownerPluginId` when another
       plugin currently owns presence.
     - **Share listening stats** — toggle, **on by default**; adds a compact
       History summary when available. Errors are ignored silently.
     - **Presence button label / URL** — first link button (defaults
       `Get Sonarium` / `https://sonariumapp.github.io/`; empty URL hides it).
     - **Second presence button label / URL** — optional second button.
   - **Fluxer custom status** (custom status only, not Rich Presence)
     - **Share custom status on Fluxer** — toggle, **off by default**.
     - **Fluxer session token** — password field, placeholder `flx_…`; only
       user session tokens starting with `flx_`; OAuth/bot tokens are rejected
       by the API for settings.
     - **Fluxer custom status** — read-only state/error (never shows the token).
   - **Stoat custom status** (custom status only, not Rich Presence)
     - **Share custom status on Stoat** — toggle, **off by default**.
     - **Stoat session token** — password field.
     - **Stoat custom status** — read-only state/error (never shows the token).
3. For Discord Rich Presence, turn the Discord toggle on and play. Status
   changes between `Ready — waiting for playback.`,
   `Active — sharing playback on Discord.` and
   `Paused — showing a fixed elapsed/remaining time.`.
4. For Fluxer/Stoat, paste your session token, turn the provider on, and play.
   The provider snapshots the current account status once per session and:
   - sets a custom status while Sonarium has a current track:
     - playing: `🎧 {title} — {artist}`
     - paused: `⏸ {title} — {artist}`
     - truncated Unicode-safely to at most 128 characters; no artwork, buttons,
       URLs, listening stats or paused timer are included;
   - restores the previous status (Fluxer: exact `custom_status`
     object/null; Stoat: previous status text or `{ "remove": ["StatusText"] }`)
     when playback stops, the provider is disabled, or the plugin is
     disabled/unloaded.
5. Change the Discord application id in Sonarium **Preferences → Integrations**
   (`integrations.discord.applicationId`). The plugin does not create or
   override it.

### status values (Discord)

| status | meaning |
| --- | --- |
| `Unavailable — host build does not include Discord RPC support.` | `api.DiscordPresence` is missing, or `getStatus()` returned `available: false` / threw. |
| `Off — enable above to share listening activity on Discord.` | host supports it, toggle is off. |
| `Ready — waiting for playback.` | enabled, nothing is currently being shared. |
| `Active — sharing playback on Discord.` | a playing snapshot was accepted by the host. |
| `Paused — showing a fixed elapsed/remaining time.` | a paused snapshot was accepted; the host renders a fixed elapsed/remaining readout in the Discord state line. |
| `Error — <message>` | the host rejected a call; the error is shown until the next success. Legacy `discord-presence-owned` rejections are treated as informational and never shown as errors. |
| `Off — plugin is disabled.` | the plugin was disabled or unloaded. |

The endpoint field shows what the host reports: endpoint/bridge kind,
application id, connection state and informational `owned by <pluginId>` when
another plugin currently owns presence. With the last-writer-wins host the
plugin publishes normally on the next sync rather than showing an ownership
error.

Fluxer/Stoat status fields show safe provider states such as
`Checking Fluxer session…`, `Ready — waiting for playback.`,
`Active — sharing custom status on Fluxer.`, `Off — …`,
`Error — Fluxer rejected the session token (HTTP 401).` or
`Error — Stoat request failed (HTTP 429).`. They never include tokens or
response bodies.

### behaviour

**Discord Rich Presence (host path):**

- `api.DiscordPresence.setNowPlaying(snapshot)` on play, pause/resume, seek,
  track change, duration/artwork/button/stats changes and when **Share listening
  stats** changes.
- snapshot fields: title, artist, optional album, `isPlaying`,
  `positionSeconds`, `durationSeconds`, `startedAt` while playing;
  `artworkUrl` only from a valid public http(s) track artwork URL;
  up to two `buttons` (labels ≤32 chars, http(s) URLs ≤512 chars, invalid URLs
  filtered, empty URL hides a button); optional `listeningStats.summary` from
  `api.History.getSummary('all', 1)` (first line after the colon, ≤64 chars).
  `trackUrl` is supported by the host contract but not configured/sent here.
- paused: `isPlaying: false`, `positionSeconds`, `durationSeconds`, no
  `startedAt`; host renders a fixed elapsed/remaining readout.
- stopped/no current item: `api.DiscordPresence.clear()`.
- History errors/missing History/empty summaries are ignored silently; presence
  and status are unaffected.
- Natural playback ticks are coalesced/deduplicated in the plugin; the host
  owns rate limiting. Failed sets are retried on the next real state change
  with a 15-second minimum backoff; legacy ownership errors are informational.
- Ownership is last-writer-wins: any authorized plugin can publish and becomes
  `ownerPluginId`; `clear()` only clears when the caller is the current owner
  and is otherwise a no-op.

**Fluxer custom status (account-wide, not Rich Presence):**

- Discovery: `GET https://fluxer.com/.well-known/fluxer` →
  `endpoints.api_public`; falls back to `https://fluxer.com/api` when discovery
  fails or is incomplete.
- Token: user session token starting with `flx_`, sent as
  `Authorization: <token>` (raw). OAuth/bot tokens are rejected for settings;
  invalid/401/403 responses show a safe error and are not retried in a loop.
- Snapshot/validate: `GET {api}/v1/users/@me/settings`; stores the exact
  original `custom_status` object (`text`, `emoji_id`, `emoji_name`,
  `expires_at`) or `null` in memory for the session.
- Update: `PATCH {api}/v1/users/@me/settings` with
  `{ "custom_status": { "text": "…" } }` only; the online `status` field is
  **not** sent/changed.
- Restore: on playback stop, provider disable, or plugin disable/unload,
  `PATCH` with `{ "custom_status": <exact original or null> }`.
- Rate limit: 20 settings updates/10 seconds; the provider coalesces updates
  to the latest desired status and keeps one request in flight.
- Custom status text max 128 chars; links/blocked text may be filtered by
  Fluxer; custom status is not Rich Presence and has no artwork/buttons/timer.

**Stoat custom status (account-wide, not Rich Presence):**

- Token header: `X-Session-Token: <token>` (user-entered session token).
- Snapshot/validate: `GET https://api.stoat.chat/users/@me`; stores prior
  `status.text` (if non-empty) for the session.
- Update: `PATCH https://api.stoat.chat/users/@me` with
  `{ "status": { "text": "…" } }`; **`presence` is omitted** so online status
  is unchanged. Text max 128 chars.
- Restore: prior non-empty status text is restored with
  `{ "status": { "text": "<prior>" } }`; if there was none, clears with
  `{ "remove": ["StatusText"] }`.
- Rate limit: 2 PATCH requests/10 seconds → the provider throttles to at most
  one PATCH per 5 seconds, coalesces to the latest snapshot, keeps one request
  in flight, and uses its own timer. Restore on stop/disable is attempted
  immediately best-effort.
- 401/403/429 errors are shown as safe status text without tokens or response
  bodies; never logged with tokens/bodies.

**Providers and future ORP:**

- Fluxer and Stoat share the `PresenceProvider` abstraction in
  `src/providers/custom-status.ts`; future Discord alternatives or an ORP
  provider can plug into the same slot without changing Discord Rich Presence.
- ORP is not supported as a network provider. `src/orp.ts` exports a pure
  compatibility mapper `toOrpMusicPresence` for the abandoned 2019/2021
  `orp:music` `MusicPresence` shape, for a future local/orp bridge to consume;
  the worker never calls a network ORP endpoint. See
  [docs/OPEN_RICH_PRESENCE.md](./docs/OPEN_RICH_PRESENCE.md).

## privacy

- **Discord:** **No Discord token, no OAuth, no login, no `Connect()`.** The
  Discord provider never talks to Discord directly; it calls the host's
  `api.DiscordPresence`, `api.Playback`, `api.Queue`, `api.History` and
  `api.Settings` RPC shims. What leaves the plugin: title, artist, optional
  album, playback state/times, optional public http(s) artwork URL, optional
  button labels/URLs from settings, and optional compact History summary.
- **Fluxer/Stoat tokens are powerful user session tokens with full account
  access.** Only tokens you enter yourself are used. They are stored in
  plugin-scoped settings as **plaintext** (the plugin SDK has no vault yet;
  recommend a host vault in the future). They are sent only to the respective
  service API through the host's `api.Http.fetch` with the scoped permission
  `network:fluxer.com,*.fluxer.com,fluxer.app,api.fluxer.app,api.stoat.chat`.
  Tokens are never written to logs, status diagnostics, errors, or Discord
  presence; response bodies are never logged or surfaced in status.
- **Network access:** the only network calls are made through the host's
  `api.Http.fetch` by the Fluxer/Stoat providers (Fluxer discovery/settings and
  Stoat `/users/@me`); there is no raw `fetch`, `XMLHttpRequest`, `WebSocket`,
  or Tauri/Android bridge in the plugin. The Discord provider makes no network
  calls at all. Scoped network allows only the listed hosts.
- **History:** only `api.History.getSummary('all', 1)` is called when **Share
  listening stats** is on; only the compact summary string (≤64 chars) is sent
  to Discord. Errors are swallowed.
- **Settings:** plugin-scoped settings only
  (`plugin.sonarium-plugin-mobile-rpc.*`). Declared permissions:
  `discord-presence`, `playback`, `queue`, `history`, and the scoped
  `network:fluxer.com,*.fluxer.com,fluxer.app,api.fluxer.app,api.stoat.chat`.
  No `storage`, `credentials`, unscoped `network`, or other grants.

## limitations

- **Android only; not for desktop.** Sonarium's existing desktop Discord
  integration is separate and not this plugin. The host `api.DiscordPresence`
  capability is Android-only and its native Discord Social SDK bridge is
  build-gated (not in 1.0.7 yet).
- **Phoenix:** official Phoenix switched inside the official Discord client
  (`com.discord` Nitro early access) uses the same host SDK path and is
  supported. Side-by-side Phoenix (`com.discord.phoenix`) is not bound by the
  official Social SDK; the host would need future Android Binder binding for
  `com.discord.socialsdk.rpc.IDiscordRpcService` across package candidates.
  Phoenix has no Flux/`LOCAL_ACTIVITY_UPDATE` plugin surface; see
  [integrations/phoenix/README.md](./integrations/phoenix/README.md).
- **Fluxer/Stoat are custom status, not Rich Presence.** No artwork, buttons,
  clickable links, listening stats or elapsed/remaining timer are shown in
  those statuses; text is capped at 128 Unicode chars and may be filtered by
  the service. Paused status has no timer.
- **Token/restore caveats:** Fluxer/Stoat tokens live in plaintext plugin
  settings until a host vault exists. The previous status snapshot is kept in
  memory per session; a process crash/kill before restore can leave the
  Sonarium status behind until changed manually or on a later successful
  session. Stoat PATCH is throttled (2/10s; 5s minimum spacing) and restore on
  disable is best-effort; if rate-limited it may fail with a status error.
- **Fluxer** discovery/API availability and custom-status link/blocked-text
  behavior are controlled by Fluxer; 401/403/429 failures are reported safely.
  **Stoat** PATCH/`remove` semantics follow the API contract; if the service
  changes status clearing behavior, restore best-effort may leave text.
- **ORP:** no active public standard exists; only a pure legacy-shape helper
  is provided and no ORP network support is advertised.
- Album art requires a public HTTP/HTTPS track artwork URL; local-file artwork
  and invalid URLs are omitted; no upload.
- Listening stats depend on History availability; only the 64-char summary is
  sent; numeric totals are not populated.
- `trackUrl` and >2 buttons are not configurable/sent. Paused Discord readout
  is fixed host-generated text and does not advance.
- Discord ownership is last-writer-wins; another plugin can overwrite
  presence; clear is owner-only.
- Modded Discord clients (Aliucord, Raincord, Valenced, Unbound) are not
  reachable through `api.DiscordPresence`; only separate optional companion
  scaffolds exist in `integrations/`.

## development

Requires Node.js 22.12+ (or 24+) and npm.

```sh
npm install
npm run type-check
npm test
npm run build
```

`npm run build` validates the manifest, scans the source and bundle for
forbidden APIs (only the host `api.Http.fetch` is allowed for provider network
calls), bundles `src/index.ts` with esbuild (CommonJS, ES2022, browser
platform, SDK/React external), and writes the community-plugin layout:

```text
dist/sonarium-plugin-mobile-rpc/0.2.0/index.js
dist/sonarium-plugin-mobile-rpc/0.2.0/plugin.zip   # package.json + index.js (+ assets/)
```

It prints the zip SHA-256. The zip's `package.json` has `"main": "index.js"`;
the repo manifest keeps `"main": "src/index.ts"` for source builds. `dist/` is
checked in like the community registry's built output so the current zip can be
downloaded directly. Re-run `npm run build` after changing `src/`.

The tests cover metadata mapping, artwork URL filtering, button/stats
normalization and settings updates, pause/resume/stop transitions, seek
coalescing, missing host API and unavailable/throwing `getStatus()`, failing
host calls and backoff, legacy ownership rejection handling, cleanup on setting
off/disable/unload, Fluxer discovery/PATCH/restore and 401 handling, Stoat
headers/body/rate-limit coalescing/restore and 401 handling, custom-status
truncation, provider toggle/cleanup behavior, no token leakage in logs/status,
the ORP legacy-shape helper, and static checks that the source has no raw
network or native escape hatches.

### submitting to the registry

The manifest and output layout match
[sonarium-community-plugins](https://github.com/sonariumapp/sonarium-community-plugins)
submissions (`ID` regex, AGPL license, `main` entry, esbuild CJS bundle,
deterministic fflate zip, zip under 2 MB), with one caveat: that validator's
permission allowlist may only accept its legacy set (`network`, `library`,
`history`, `favorites`, `playlists`, `downloads`, `storage`, `credentials`,
`shell`, `none`). It needs `discord-presence`, `playback`, `queue` and scoped
`network:<hosts>` support added (and the app's `CAPABILITIES` /
`getUnknownPermissions` updated) before a submission passes validation without
warnings. The build script accepts `network:fluxer.com,...` syntax; verify the
validator's current allowlist before submitting.

## license

AGPL-3.0-only. See [LICENSE](./LICENSE). The reference scaffolds under
`integrations/` are original code under the same license; do not copy
incompatible code (Aliucord/Rain managers, Rain's MPL-licensed sources,
Sunbird's EUPL-1.2 sources, or other projects' code) into this repository. See
[COMPATIBILITY.md](./COMPATIBILITY.md).
