# Aliucord / Aliucord Manager (not supported)

Aliucord Manager is an installer/patcher for Aliucord, a patched Discord
Android client (Discord 126.21 in the research snapshot). It is **not** a
presence backend and exposes no public RPC/presence API that another app or
plugin can call. Aliucord itself has no hosted presence/RPC facility that this
repository can target, and the host path in the main plugin
(`api.DiscordPresence`: desktop Discord IPC / Android Discord Social SDK talking
to official Discord) does not reach it either.

There is therefore no companion scaffold for Aliucord here.

## licensing note

Aliucord Manager and its loader components are OSL-3.0 (Open Software License
3.0), which is incompatible with this repository's AGPL-3.0-only license. Do
not copy or adapt Aliucord Manager code into this repository. This file is
documentation only.

Modded clients such as Aliucord violate Discord's Terms of Service; use at your
own risk. Not affiliated with or endorsed by Aliucord.
