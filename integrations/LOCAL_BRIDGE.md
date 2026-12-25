# Sonarium local now-playing bridge (companion contract)

This is the optional HTTP/JSON contract used by the companion plugin/addon
scaffolds under `integrations/` for Discord Android client mods (Raincord,
Valenced, Unbound). It is **separate from `api.DiscordPresence`** and is not
implemented by this repository or by the main worker plugin.

The main plugin talks to the host's native `api.DiscordPresence` capability and
never makes network calls. For modded clients, the host may instead/also expose
a localhost-only read endpoint while the user has opted in to sharing; the
companion runs inside the modded Discord client, polls that endpoint and sends
Discord's internal `LOCAL_ACTIVITY_UPDATE` action.

## transport

- Default base URL: `http://127.0.0.1:38471` (configurable in the companion).
- Bind address: **loopback only** (`127.0.0.1`). Never bind `0.0.0.0`, a LAN
  address, or a public interface.
- No authentication token, no OAuth, no Discord user token, no `account-token`
  permission, no debugger/eval WebSocket. The only protection boundary is
  loopback plus opt-in.
- The endpoint should be disabled unless the user enabled companion sharing.

### `GET /api/v1/presence`

Response `200 OK`:

```http
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
```

Body:

```json
{
  "schemaVersion": 1,
  "status": "playing",
  "track": {
    "title": "Blue Monday",
    "artist": "New Order",
    "album": "Power, Corruption & Lies",
    "artworkUrl": "https://example.invalid/art.jpg"
  },
  "positionMs": 30123,
  "durationMs": 225000,
  "updatedAtMs": 1800000030123,
  "startedAtMs": 1800000000000,
  "revision": "optional-opaque-change-token"
}
```

Field types:

```ts
type BridgePresence = {
  schemaVersion: 1;
  status: 'playing' | 'paused' | 'stopped';
  track: {
    title: string;          // required for playing/paused; trimmed, 1..128 chars
    artist: string;         // required; may be "Unknown artist"
    album?: string;         // optional; omitted when empty
    artworkUrl?: string;    // optional http(s) URL/key for best-effort assets
  } | null;                 // null when stopped (ignored otherwise)
  positionMs: number;       // finite, >= 0; clamped to durationMs; 0 when stopped
  durationMs: number | null;// finite, > 0, or null/omitted when unknown
  updatedAtMs: number;      // Unix epoch milliseconds, > 0 (required)
  startedAtMs?: number;     // Unix epoch ms where position 0 happened (optional)
  revision?: string;        // optional opaque string; plugins still diff activity
};
```

Semantics:

- `status: "stopped"` or `track: null` means clear presence (`activity: null`).
- `status: "paused"` means show text but **no** timestamps/timer.
- `status: "playing"` means show text and `timestamps.start`. If `startedAtMs`
  is omitted, the companion computes `start = nowMs - positionMs` (never in the
  future). If `durationMs` is present, the companion sets
  `timestamps.end = start + durationMs`.
- `revision` is only a hint; companions compare normalized activities with a
  3-second seek tolerance so natural playback ticks do not re-dispatch.
- Non-2xx responses, invalid JSON, wrong `schemaVersion`, or connection errors
  mean “bridge unavailable”: the companion logs once and clears any activity it
  previously showed. It retries on the next poll.

## companion behaviour

Reference implementation: [`integrations/shared/sonarium-bridge.js`](./shared/sonarium-bridge.js)
(ESM, no dependencies, runtime-agnostic). It is covered by
`tests/integrations.test.ts`.

- Poll immediately on start, then every **16 seconds** (`POLL_INTERVAL_MS`),
  one request at a time, with a 5-second fetch timeout where supported.
- Map to a Discord `Activity` (`type: 2` Listening, `name: "Sonarium"`,
  `application_id` from the companion's configured app id, `details` = title,
  `state` = artist or `artist — album`; text clamped to 128 chars).
- Dispatch `LOCAL_ACTIVITY_UPDATE` **only when the mapped activity changes**
  (track, artist, album, pause/resume, duration, asset, or seek > 3 s).
  Natural ticks that keep the same start timestamp are ignored.
- Resolve assets best-effort via Discord's `getAssetIds`/`fetchAssetIds` using
  the bridge `artworkUrl` as the candidate. If resolution is unavailable or
  fails, dispatch without `assets`.
- On stop/disable, cancel the timer, wait for any in-flight poll, then dispatch
  `activity: null` once if an activity was shown.
- Never fetch anything other than the configured loopback bridge URL. Never
  request `account-token`, OAuth, a user token, or use an eval/debugger socket.

## host implementation notes (proposed)

- Expose the endpoint from the Sonarium Android host only behind an explicit
  user setting; reuse the same playback/queue state that feeds
  `api.DiscordPresence`.
- Keep `updatedAtMs` current on each request and compute `positionMs` from the
  playback clock (or a recent snapshot plus elapsed time while playing).
- Do not put secrets, file paths, device identifiers, or tokens in the JSON.
- Bind `127.0.0.1` and reject non-loopback requests; emit `Cache-Control:
  no-store`.
- If the host cannot provide the bridge, the official `api.DiscordPresence`
  path is unaffected and companions simply remain unconfigured/unavailable.
