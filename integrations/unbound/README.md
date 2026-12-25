# Unbound companion scaffold (reference, untested)

Unbound (`https://unbound.rip`, `marioparaschiv/unbound`, GPL-3.0) is a Discord
mobile client mod/loader with addons built using `@unbound-app/cli` and
`@unbound-app/api`. Its public HTTP API at
`https://unbound.rip/api/v1/openapi.json` is marketplace/catalog only; it has no
presence endpoint. In-client presence is done by dispatching Discord's internal
Flux action:

```js
flux.dispatch({
  type: 'LOCAL_ACTIVITY_UPDATE',
  activity, // or null to clear
  socketId,
});
```

This folder is a standalone Unbound addon scaffold that polls the optional
Sonarium loopback bridge described in
[`../LOCAL_BRIDGE.md`](../LOCAL_BRIDGE.md). It is **not built, tested on a
device, or published to the Unbound marketplace**.

## files

| file | purpose |
| --- | --- |
| `manifest.json` | Unbound manifest; restricts `network` to `127.0.0.1`; **no** `permissions` / `account-token` |
| `settings.ts`, `i18n/en-US.json` | Bridge URL and Discord application id settings |
| `src/index.tsx` | Unbound entry (`start` / `stop`) |
| `src/lib/presence.ts` | Unbound adapter: `flux.dispatch`, `LocalActivity` store, `metro.findByProps` asset resolver |
| `rollup.config.mjs`, `package.json`, `tsconfig.json` | Scaffold matching the Unbound plugin template layout |

The source imports `../../../shared/sonarium-bridge.js`. Copy that file and
`sonarium-bridge.d.ts` into `src/lib/` (and update the import) before packaging
this as a standalone addon repository.

## behavior

- Polls `GET /api/v1/presence` immediately and every ~16 s, one request at a
  time.
- Builds an activity (`type: 2` Listening, `name: "Sonarium"`, title/artist or
  `artist — album`) and dispatches only when it changes; natural playback ticks
  keep the same start timestamp and are ignored.
- Paused: no `timestamps`, no timer. Stopped/invalid/unreachable/disable:
  dispatches `activity: null` once if an activity was shown.
- Ensures `flux.getStore('LocalActivity', { lazy: false })` before dispatch.
- Resolves artwork best-effort with `metro.findByProps('fetchAssetIds',
  'getAssetIds')` and `createAssetResolver`; failures simply omit `assets`.
- Never requests `account-token` or any Discord credential/token. Do **not** add
  `permissions: ["account-token"]` or read account tokens.

## building later (not run here)

The scaffold was not compiled here because the Unbound toolchain is not
installed in this repo. Once copied to a machine with Bun and `ubd`:

```sh
bun install
bun run build     # rollup -c -> @unbound-app/cli/rollup
bun run check     # ubd check
bun run test      # bun test (no tests are included in this scaffold)
```

Replace the placeholder author id `"0"` in `manifest.json` and the default
application id `"0"` in `settings.ts` before building. Follow Unbound's
publishing flow (`ubd auth login`, `ubd publish`) in a separate addon repo if
this is ever submitted to its marketplace; nothing has been submitted.

## caveats

- Unbound is GPL-3.0 and this repository is AGPL-3.0-only. This scaffold is
  original code under AGPL-3.0-only; confirm license compatibility and the
  Unbound review rules with its maintainers before publishing or upstreaming.
- Do not copy code from Unbound's own plugins or repositories.
- Mobile limitation: Discord only sends activity while it is open/foreground;
  when backgrounded the presence can stay stale or be cleared by the client.
- This is a third-party reference scaffold; it is not affiliated with or
  endorsed by Unbound.
