# host contract: `api.DiscordPresence`

This is the contract the plugin expects from Sonarium's plugin host. It is not
part of `@nuclearplayer/plugin-sdk` 2.12.0 yet. The plugin uses a narrow local
type (`src/discord.ts`) and only imports SDK types at compile time.

## capability and permission

- API domain: `api.DiscordPresence`
- Manifest permission: `discord-presence` (plus `playback` and `queue` for the
  state reads/subscriptions the plugin uses)
- The host must enforce the `discord-presence` grant before any method runs and
  must reject calls from a plugin that did not declare it.

## types

```ts
type NowPlayingSnapshot = {
  title: string;             // trimmed, 1..128 characters
  artist: string;            // trimmed, 1..128 characters
  album?: string;            // trimmed, 1..128 characters; omitted when empty
  isPlaying: boolean;
  positionSeconds?: number;  // finite, >= 0, whole seconds in practice
  durationSeconds?: number;  // finite, > 0; omitted when unknown
  startedAt?: number;        // Unix seconds; only sent while isPlaying
};

type DiscordPresenceHostStatus = {
  available: boolean;        // host build has working native Discord RPC
  reason?: string;           // why unavailable / additional diagnostic
  endpoint?: string;         // e.g. "discord-social-sdk/1.10 (android)"
  applicationId?: string;    // non-secret Discord application id
  connected?: boolean;       // native client session is up
  signedIn?: boolean;        // Discord app installed and signed in
  enabled?: boolean;         // host-side integration switch
  ownerPluginId?: string | null; // plugin currently holding presence
  lastError?: string;
};

interface DiscordPresenceAPI {
  setNowPlaying(snapshot: NowPlayingSnapshot): Promise<void>;
  clear(): Promise<void>;
  getStatus(): Promise<DiscordPresenceHostStatus>;
}
```

All arguments and return values must be plain JSON (the worker RPC layer
already enforces this with `toPlainJsonArgs` / `toPlainJson`).

## `startedAt` and timestamps

`startedAt` is the Unix second at which the current track's position `0`
happened: `floor(nowSeconds) - positionSeconds`. While playing, the host should
map it to Discord's `timestamps.start` and, when `durationSeconds` is present,
`timestamps.end = startedAt + durationSeconds`. The host may recompute this from
`positionSeconds` with its own clock, but must not accept a future `startedAt`.
When `isPlaying` is false, the plugin omits `startedAt`; the host must not render
elapsed/remaining timers for a paused presence.

## method semantics

### `getStatus()`

- Should resolve, even when RPC is unsupported: return
  `{ available: false, reason?: string }` instead of throwing. The plugin also
  treats a rejected `getStatus()` as unavailable, so either way it shows
  `Unavailable — host build does not include Discord RPC support.` and stops
  sharing.
- `available` describes whether this host build provides the native Discord
  RPC bridge. It must stay `true` even if the Discord app is currently closed or
  signed out; put that transient state in `connected` / `signedIn` / `reason`.
  If `available` is false the plugin will not subscribe to playback or queue
  events or attempt presence updates.
- `available` false, a missing `api.DiscordPresence` object or a partial object
  (missing any method) all degrade to the same unsupported status; the plugin
  does not throw.

### `setNowPlaying(snapshot)`

- Validate and normalize the payload. Reject invalid input with an `Error` that
  has a stable `.code` (e.g. `discord-presence-invalid`); the plugin only shows
  `error.message`.
- Become (or remain) the single owner of presence for the calling plugin.
  Reject a different plugin while another owner holds presence with
  `discord-presence-owned` and `ownerPluginId` in `getStatus()`.
- Own rate limiting and coalescing. Resolve accepted calls even if the native
  update is throttled/debounced; always apply the latest snapshot. Reject only
  when the native layer cannot accept the update (Discord missing/not signed
  in, SDK error, no longer available).
- Map `isPlaying: true` to details/state with Discord timestamps; map
  `isPlaying: false` to a paused activity without timestamps.
- The plugin already coalesces natural ticks and only sends on meaningful
  changes (track, status, seek beyond 3s, duration). Do not rely on that for
  rate limiting; the host is still the authority.

### `clear()`

- Idempotent. Clears the native presence with `ClearRichPresence`, releases
  ownership if the caller held it, and resolves even if there was nothing to
  clear. If a different plugin owns presence, leave it alone and resolve.
- The plugin calls `clear()` on stop/no current item, on toggling the setting
  off, and on `onDisable` / `onUnload`. The host should also clear presence if
  a plugin worker is torn down without a clean hook call.

## native Android side

- Discord Social SDK 1.10+ (Android), unauthenticated flow:
  `SetApplicationId`, `UpdateRichPresence`, `ClearRichPresence`.
- No `Connect()`, no OAuth, no Discord user token. The host owns the Discord
  application id; it is not passed through this API.
- The native bridge should handle the Discord app being absent or signed out
  and report it through `getStatus()` / rejected calls rather than crashing.
- Only expose `api.DiscordPresence` on Android (or return
  `{ available: false }` elsewhere).

## wiring in sonarium-app (current tree)

The current app tree does not have this capability yet. To add it:

1. **plugin-sdk**: add `DiscordPresenceAPI` / snapshot / status types under
   `packages/plugin-sdk/src/types/` (e.g. `discordPresence.ts`), register
   `readonly DiscordPresence` on `NuclearAPI` in `api/index.ts`, export the
   types from `src/index.ts`.
2. **permissions**: add `discord-presence` (and `playback`, `queue` if those
   reads/subscriptions should become gated) to `CAPABILITIES` in
   `packages/player/src/services/plugins/pluginPermissions.ts`, and to the
   permission allowlist in the community plugins validator (`PERMISSIONS` in
   `sonarium-community-plugins/scripts/lib.mjs`) and registry tooling.
3. **host API**: create the native-backed host in `createPluginAPI.ts` and pass
   it into `new NuclearPluginAPI({ discordPresenceHost, ... })`. Wrap it with
   `guardHost(host, pluginId, capabilities, 'discord-presence')` so the grant is
   enforced and the host knows the caller for single-owner state and cleanup.
   The host should also be told when a plugin is disabled/unloaded so it can
   release ownership (or clear on `clear()` plus a worker-dispose fallback).
4. **worker RPC**: add `'DiscordPresence'` to `PLUGIN_API_DOMAINS` and
   `setNowPlaying | clear | getStatus` to `PluginApiMethodMap` /
   `PLUGIN_API_METHODS` in `packages/player/src/services/plugins/pluginRpc.ts`;
   add the `DiscordPresence` shim to `apiShim` in `pluginWorkerRuntime.ts`,
   forwarding to `call('DiscordPresence', method, args)`. No subscriptions are
   needed. `pluginWorkerHost.ts` handles plain method calls through the
   existing `handleHostCall` path; the plugin id is known from the host
   instance.
5. **platform gate**: on non-Android builds, either omit the domain or have
   `getStatus()` return `{ available: false, reason: 'Android only' }`.

## compatibility with modded Discord clients

`api.DiscordPresence` is the **official Discord only** path: the host's native
Discord Social SDK 1.10+ unauthenticated flow talks to the installed, signed-in
official `com.discord` app. A worker plugin cannot inject into another client
mod, and the main plugin makes no network calls.

| client | routes through `api.DiscordPresence`? | companion path |
| --- | --- | --- |
| Official Discord (`com.discord`) | yes, when the host ships this capability | none needed |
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
- On enable: calls `getStatus()`, then subscribes to
  `api.Playback.subscribe` and `api.Queue.subscribeToCurrentItem`, does an
  immediate sync, and publishes diagnostics via plugin-scoped settings
  `status` and `endpoint`.
- On failure: catches every rejection, shows `Error — <message>`, backs off
  retries for 15 seconds, and never lets an error escape a lifecycle hook.
- On cleanup: unsubscribes all listeners, waits for an in-flight sync, then
  clears presence and writes `Off — plugin is disabled.`.
