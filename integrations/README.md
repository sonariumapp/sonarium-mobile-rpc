# Companion integrations (optional, reference scaffolds)

These folders are **separate, optional scaffolds** for Discord Android client
mods that cannot be reached through the host's Android-only official
`api.DiscordPresence` / Discord Social SDK path. They are not bundled into
`dist/sonarium-plugin-mobile-rpc/0.1.0/plugin.zip`, are not loaded by the main
plugin, and are not published or verified on real devices.

Read [../COMPATIBILITY.md](../COMPATIBILITY.md) for the full matrix and
licensing/ToS caveats, and [LOCAL_BRIDGE.md](./LOCAL_BRIDGE.md) for the
localhost HTTP/JSON bridge contract they all share.

| folder | target | status |
| --- | --- | --- |
| [`unbound/`](./unbound/README.md) | Unbound addon (`@unbound-app/cli` / `@unbound-app/api`) | Blueprint/source scaffold; not built or published |
| [`valenced/`](./valenced/README.md) | Valenced external JS plugin (manifest format 1) | Blueprint/source scaffold; not built or published |
| [`raincord/`](./raincord/README.md) | Raincord built-in plugin (upstream PR only) | Reference source; no third-party plugin loader |
| [`phoenix/`](./phoenix/README.md) | Phoenix / side-by-side Phoenix | Documentation only; no plugin scaffold, no `LOCAL_ACTIVITY_UPDATE`/Flux in Phoenix |
| [`aliucord/`](./aliucord/README.md) | Aliucord / Aliucord Manager | No integration possible; documentation only |
| [`shared/`](./shared/sonarium-bridge.js) | Shared pure helper module + TypeScript declarations | Covered by `tests/integrations.test.ts` |

Fluxer and Stoat custom-status support and the ORP legacy-shape helper live in
the main plugin (`src/providers/`, `src/orp.ts`); they are not companion
scaffolds. See [../docs/OPEN_RICH_PRESENCE.md](../docs/OPEN_RICH_PRESENCE.md).

## packaging the shared helper

The scaffolds import `integrations/shared/sonarium-bridge.js` by relative path
so the repo has one implementation of parsing, mapping, diffing and polling.
When copying a scaffold into a standalone upstream plugin repository, copy
`shared/sonarium-bridge.js` and `shared/sonarium-bridge.d.ts` into that addon
folder and update the relative import (or let the addon bundler bundle them).
The main Sonarium plugin build only reads `src/` and `package.json`, so these
folders do not affect it; `tests/integrations.test.ts` exercises only the pure
shared helpers and static manifest/source checks.
