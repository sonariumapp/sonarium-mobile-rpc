# Phoenix compatibility notes (docs-only)

Phoenix is Discord's early-access mobile client. There are two very different
ways it shows up, and only one shares the existing host Social SDK path:

1. **Official Phoenix switched inside the official Discord app** (Nitro early
   access): it is still package `com.discord`, so the Sonarium Android host's
   existing `api.DiscordPresence` / Discord Social SDK path works exactly like
   normal official Discord. **Supported** by the main plugin, assuming the
   Sonarium Android build includes the native host bridge.
2. **Side-by-side Phoenix (`com.discord.phoenix`)** installed via
   [Vendicated/DiscordPhoenixPatcher](https://github.com/Vendicated/DiscordPhoenixPatcher)
   or [Sunbird](https://sunbird.tools): it is a separate package, and the
   official Discord Social SDK only binds the official `com.discord` package.
   The main plugin cannot reach it. The host would have to bind Android Binder
   service `com.discord.socialsdk.rpc.IDiscordRpcService` for package
   candidates such as `com.discord`, `com.discord.phoenix`, and similar; that
   is a **host-side limitation / future work**, not a plugin change.

There is **no plugin or addon scaffold here** because Phoenix does not expose
Discord's React Native/Flux internals to third-party plugins. In particular,
do **not** try to use `LOCAL_ACTIVITY_UPDATE` / Flux hooks for Phoenix: that is
an internal Discord client mechanism for other mods, not a Phoenix API.

## Research notes (snapshot 2026-12-25)

- **DiscordPhoenixPatcher** (`https://github.com/Vendicated/DiscordPhoenixPatcher`):
  patcher for running Phoenix side by side using package `com.discord.phoenix`.
  - PR [#25](https://github.com/Vendicated/DiscordPhoenixPatcher/pull/25)
    (`RpcCacheProvider`) seeds `FastCacheStore` / `CacheStore` so the patched
    client has cached RPC/runtime data; it does not turn Phoenix into an
    external presence API.
  - Open issue [#72](https://github.com/Vendicated/DiscordPhoenixPatcher/issues/72):
    logout after restart.
  - Browser-source note: DiscordPhoenixPatcher includes a patched browser /
    web-source loading path for the Phoenix client; this is unrelated to
    Sonarium's native Social SDK binding and does not provide a Sonarium plugin
    surface.
- **Sunbird** (`https://sunbird.tools`, `https://github.com/sunbird-tools/sunbird`):
  a desktop Discord client mod, not an Android presence provider. Its presence
  surface is desktop-only (`gateway.onSend` / activity payload modification, see
  docs); it exposes no mobile presence API for another app. Issue
  [#622](https://github.com/sunbird-tools/sunbird/issues/622) is open for RPC
  cache work. License: EUPL-1.2. Do not copy its code into this AGPL-3.0-only
  repository.
- **PhoeCord Android**: unreleased at research time; no installable Android
  client or presence API to target.
- Side-by-side Phoenix is **not** bound by the official Social SDK, which
  targets `com.discord`; future host support would need the Android Binder
  service above (and matching package/signature checks) before this plugin
  could use the official `api.DiscordPresence` path with it.
- Modded/side-by-side clients can violate Discord's Terms of Service; use at
  your own risk. Not affiliated with or endorsed by Discord, Phoenix,
  DiscordPhoenixPatcher, Sunbird or PhoeCord.
