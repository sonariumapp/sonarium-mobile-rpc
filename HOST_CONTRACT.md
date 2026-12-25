# host contract: `api.DiscordPresence`

This is the contract the plugin expects from Sonarium's plugin host. It is not
part of `@nuclearplayer/plugin-sdk` 2.12.0 yet. The plugin uses a narrow local
type (`src/discord.ts`) and only imports SDK types at compile time.

The Sonarium host now implements this extended contract (desktop via existing
Discord IPC, Android via a build-gated native Discord Social SDK bridge). This
document describes both the plugin-facing behavior and the host semantics the
plugin relies on.

## capability and permission

- API domain: `api.DiscordPresence`
- Manifest permission: `discord-presence` is required explicitly, including for
  legacy plugins; the host rejects calls from a plugin that did not declare it.
- The plugin also declares `playback`, `queue` and `history`; those are known
  host domains used for playback/queue reads and the optional listening
  summary. `history` is only called through `api.History.getSummary('all', 1)`
  while the user has **Share listening stats** enabled.

## types

```ts
type DiscordPresenceButton = {
  label: string;             // trimmed, 1..32 characters
  url: string;               // http(s), <= 512 characters
};

type DiscordPresenceListeningStats = {
  summary?: string;          // compact text, <= 64 characters
  totalPlays?: number;       // optional non-negative integer
  artistPlays?: number;      // optional non-negative integer
};

type NowPlayingSnapshot = {
  title: string;             // trimmed, 1..128 characters
  artist: string;            // trimmed, 1..128 characters
  album?: string;            // trimmed, 1..128 characters; omitted when empty
  artworkUrl?: string;       // http(s) URL for Discord large_image
  trackUrl?: string;         // http(s) URL mapped to clickable details_url
  buttons?: DiscordPresenceButton[]; // max 2
  listeningStats?: DiscordPresenceListeningStats;
  isPlaying: boolean;
  positionSeconds?: number;  // finite, >= 0, whole seconds in practice
  durationSeconds?: number;  // finite, > 0; omitted when unknown
  startedAt?: number;        // Unix seconds; only sent while isPlaying
};

type DiscordPresenceHostStatus = {
  available: boolean;        // host build/platform has working Discord RPC
  reason?: string;           // why unavailable / additional diagnostic
  endpoint?: string;         // e.g. "discord-social-sdk/1.10 (android)" or desktop IPC
  applicationId?: string;    // core setting integrations.discord.applicationId
  connected?: boolean;       // native/desktop Discord session is up
  signedIn?: boolean;        // Discord app available/signed in where applicable
  enabled?: boolean;         // host-side integration switch
  ownerPluginId?: string | null; // plugin that most recently published presence
  lastError?: string;
};

interface DiscordPresenceAPI {
  setNowPlaying(snapshot: NowPlayingSnapshot): Promise<void>;
  clear(): Promise<void>;
  getStatus(): Promise<DiscordPresenceHostStatus>;
}
```

All arguments and return values must be plain JSON (the worker RPC layer
already enforces this with `toPlainJsonArgs` / `toPlainJson`). The plugin
filters/normalizes optional fields before calling `setNowPlaying`: invalid
artwork/track URLs are omitted rather than failing the whole update, invalid or
empty-URL buttons are dropped, labels are capped at 32 chars, URLs at 512 chars,
and listening summaries at 64 chars.

## `startedAt`, timestamps and paused presence

`startedAt` is the Unix second at which the current track's position `0`
happened: `floor(nowSeconds) - positionSeconds`. While playing, the host maps
it to Discord's `timestamps.start` and, when `durationSeconds` is present,
`timestamps.end = startedAt + durationSeconds`. The host may recompute this
from `positionSeconds` with its own clock, but must not accept a future
`startedAt`. The plugin never sends a future timestamp.

When `isPlaying` is false, the plugin omits `startedAt` and still sends
`positionSeconds` and `durationSeconds`. Because Discord timestamps advance on
their own, the host renders a **fixed** elapsed/remaining readout in the Discord
state line for paused presence (for example
`Artist · Paused · 1:23 / 3:45`). The plugin's status text reflects this:
`Paused — showing a fixed elapsed/remaining time.`

## extended snapshot fields

- `artworkUrl`: public http(s) URL from the current item's track artwork
  (`track.artwork.items[0].url` after filtering). The host maps it to Discord
  `large_image` (resolving/storing as needed). Invalid/non-http(s) URLs are
  omitted by the plugin; the host validates and rejects invalid artwork URLs.
- `trackUrl`: optional http(s) URL; the host maps it to the clickable
  `details_url`. The plugin currently does not configure or send `trackUrl`.
- `buttons`: up to 2 `{ label, url }` entries from plugin settings; label
  trimmed/capped at 32 chars (fallback `Sonarium`), URL http(s) and <= 512
  chars, invalid entries dropped, empty URL hides the button. Host maps them to
  Discord buttons and must reject invalid button input.
- `listeningStats`: optional object. The plugin sends `summary` derived from
  `api.History.getSummary('all', 1)` (first non-empty line after the first
  colon, whitespace collapsed, max 64 chars) when **Share listening stats** is
  enabled. The host appends the formatted stats to the Discord state line,
  keeping `summary` to <= 64 chars; `totalPlays` / `artistPlays` are accepted by
  the contract but the plugin does not populate them. History errors/missing
  API/empty summaries are ignored silently by the plugin.

## method semantics

### `getStatus()`

- Should resolve, even when RPC is unsupported: return
  `{ available: false, reason?: string }` instead of throwing. The plugin also
  treats a rejected `getStatus()` as unavailable, so either way it shows
  `Unavailable — host build does not include Discord RPC support.` and stops
  sharing.
- `available` describes whether this host build/platform provides working
  Discord RPC. It must stay `true` even if the Discord app is currently closed
  or signed out; put that transient state in `connected` / `signedIn` / `reason`.
  If `available` is false the plugin will not subscribe to playback or queue
  events or attempt presence updates.
- `available` false, a missing `api.DiscordPresence` object or a partial object
  (missing any method) all degrade to the same unsupported status; the plugin
  does not throw.
- `applicationId` reports the host's core setting
  `integrations.discord.applicationId` (default `1038970224050962582`,
  configurable in Sonarium **Preferences → Integrations**). The plugin only
  displays it in the endpoint diagnostic; it cannot choose or override it.
- `ownerPluginId` is informational. The host is last-writer-wins: the plugin
  that most recently called `setNowPlaying` becomes the current owner. If the
  reported owner is another plugin, the plugin displays `owned by <id>` in the
  endpoint diagnostic and does not treat it as an error.

### `setNowPlaying(snapshot)`

- Validate and normalize the payload. Reject invalid input with an `Error` that
  has a stable `.code` (e.g. `discord-presence-invalid`); the plugin only shows
  `error.message`. Invalid optional artwork/button fields should be filtered by
  the plugin; the host still validates.
- **Last-writer-wins ownership:** any plugin authorized with
  `discord-presence` may publish; it becomes `ownerPluginId`. Do not reject a
  second plugin merely because another plugin was the previous owner. (Legacy
  single-owner hosts returned `discord-presence-owned`; the plugin treats that
  code as informational and never displays it as an error.)
- Own rate limiting and coalescing. Resolve accepted calls even if the Discord
  update is throttled/debounced; always apply the latest snapshot. Reject only
  when the Discord transport cannot accept the update (Discord missing/not
  running/not signed in, SDK/IPC error, no longer available).
- Map `isPlaying: true` to details/state with Discord timestamps; map
  `isPlaying: false` to a paused activity without timestamps and with the fixed
  elapsed/remaining readout in the state line. Append formatted listening stats
  to the state line when present. Map `artworkUrl`, `trackUrl` and `buttons`
  when present and valid.
- The plugin already coalesces natural ticks and only sends on meaningful
  changes (track, status, seek beyond 3s, duration, artwork, buttons, stats).
  Do not rely on that for rate limiting; the host is still the authority.

### `clear()`

- Idempotent. Clears the current presence with `ClearRichPresence` / the desktop
  IPC clear and releases ownership. **Only clears when the caller is the current
  owner**; if another plugin is `ownerPluginId`, leave its presence alone and
  resolve as a no-op. Resolves even if there was nothing to clear.
- The plugin calls `clear()` on stop/no current item, on toggling the setting
  off, and on `onDisable` / `onUnload`. The host should also clear presence if
  a plugin worker is torn down without a clean hook call (when it owns it).

## platforms and application id

- **Desktop:** the host exposes `api.DiscordPresence` using the existing Discord
  IPC transport on desktop builds with Discord running. `getStatus()` describes
  the IPC endpoint/connection; `available` is true when the host build supports
  the capability even if Discord is temporarily closed.
- **Android:** the host exposes `api.DiscordPresence` only when built with the
  native Discord Social SDK 1.10+ bridge (`SetApplicationId`,
  `UpdateRichPresence`, `ClearRichPresence`, unauthenticated flow, no
  `Connect()`, no OAuth, no user token). The native Android bridge is
  build-gated and is **not included in 1.0.7 yet**; builds without it return
  `{ available: false, reason }` and the plugin shows the unsupported status.
- **Application id:** host core setting `integrations.discord.applicationId`
  (default `1038970224050962582`), editable in Sonarium **Preferences →
  Integrations**. It is never passed through this API.
- The native/desktop transport must handle Discord being absent/closed/signed
  out and report it through `getStatus()` / rejected calls rather than crashing.

## wiring in sonarium-app (reference; host now implements this)

1. **plugin-sdk**: `DiscordPresenceAPI` / extended snapshot / status types are
   represented locally in `src/discord.ts` until they land in
   `@nuclearplayer/plugin-sdk`.
2. **permissions**: `discord-presence` is an explicit grant required for legacy
   plugins too; `playback`, `queue` and `history` are known domains. The plugin
   declares all four.
3. **host API**: backed by the desktop Discord IPC transport on desktop and the
   build-gated native Discord Social SDK bridge on Android. The host implements
   last-writer-wins ownership, owner-only `clear()`, snapshot validation,
   artwork/trackUrl/button/listening-stats mapping, paused fixed readout,
   `integrations.discord.applicationId` exposure, and rate limiting.
4. **worker RPC**: `DiscordPresence` domain with
   `setNowPlaying | clear | getStatus` and the settings/playback/queue/history
   domains used by the plugin.
5. **platform gate**: desktop builds provide `api.DiscordPresence` via Discord
   IPC; Android builds provide it only when the native bridge is compiled in,
   otherwise `getStatus()` returns `{ available: false, reason }`.

## compatibility with modded Discord clients

`api.DiscordPresence` is the **official Discord only** path: on desktop it uses
the existing Discord IPC transport and on Android the host's native Discord
Social SDK bridge talks to the installed, signed-in official `com.discord` app.
A worker plugin cannot inject into another client mod, and the main plugin makes
no network calls.

| client | routes through `api.DiscordPresence`? | companion path |
| --- | --- | --- |
| Official Discord desktop | yes, when the host build exposes the capability and Discord is running | none needed |
| Official Discord Android (`com.discord`) | yes, when the host build includes the native bridge (not 1.0.7) | none needed |
| Aliucord / Aliucord Manager | no; installer/patcher only, no presence API | none |
| Raincord | no; different client bundle, built-in plugins only | `integrations/raincord/` reference (upstream PR required) |
| Valenced | no; separate `app.valenced` package or rooted hooks | `integrations/valenced/` external JS plugin scaffold |
| Unbound | no; in-client addon dispatches `LOCAL_ACTIVITY_UPDATE` | `integrations/unbound/` addon scaffold |

For the modded clients, the optional companion plugins are **separate from
this contract and not enabled by the main plugin**. They require an additional
opt-in host capability that this repo does not implement: a loopback-only HTTP
endpoint `GET http://127.0.0.1:38471/api/v1/presence` returning JSON
`{ schemaVersion: 1, status: "playing"|"paused"|"stopped", track, positionMs,
durationMs, updatedAtMs }`. The exact schema, polling/diff/clear behaviour and
security constraints are in
[`integrations/LOCAL_BRIDGE.md`](./integrations/LOCAL_BRIDGE.md); the
compatibility matrix and licensing/ToS caveats are in
[COMPATIBILITY.md](./COMPATIBILITY.md).

Host notes for that optional bridge:

- Bind `127.0.0.1` only, serve `Cache-Control: no-store`, and keep the endpoint
  off unless the user explicitly enables companion sharing.
- Do not expose Discord tokens, OAuth state, `account-token`, or debugger/eval
  sockets. The bridge is read-only Sonarium playback state.
- If the host does not provide the bridge, official `api.DiscordPresence`
  behaviour is unchanged and companions stay unconfigured/unavailable.
- The bridge does not replace `getStatus`/`setNowPlaying`/`clear`, ownership, or
  host rate limiting for the main plugin.

See [COMPATIBILITY.md](./COMPATIBILITY.md) for the per-client matrix, host
capability requirements, license discrepancies (Aliucord/Rain managers OSL-3.0,
Rain MPL-2.0 vs BSD-3-Clause, Valenced GPL/AGPL, Unbound GPL-3.0 vs this repo's
AGPL-3.0-only) and the caveat that modded Discord clients violate Discord's
Terms of Service. Companion scaffolds are reference/untested and are not
published.

## plugin-side behaviour (for reference)

- Off by default. Only registers settings and probes `getStatus()` until the
  user enables the toggle.
- On enable: calls `getStatus()`, loads all settings, subscribes to
  `api.Playback.subscribe`, `api.Queue.subscribeToCurrentItem`, the enabled
  setting and the stats/button settings, does an immediate sync, and publishes
  diagnostics via plugin-scoped settings `status` and `endpoint`.
- Each sync builds the snapshot, optionally reads
  `api.History.getSummary('all', 1)` (errors silently ignored), applies
  valid artwork/buttons/listeningStats, coalesces natural ticks, deduplicates
  against the last sent snapshot, and retries failures with a 15 second minimum
  backoff. Legacy `discord-presence-owned` errors are informational, never shown
  as status errors.
- On failure: catches every rejection, shows `Error — <message>` for real host
  errors, and never lets an error escape a lifecycle hook.
- On cleanup: unsubscribes all playback/queue/settings listeners, waits for an
  in-flight sync, then calls `clear()` (owner-only on the host) and writes
  `Off — plugin is disabled.`.
