# Sonarium Rich Presence

Polls the optional Sonarium loopback now-playing bridge
(`GET http://127.0.0.1:38471/api/v1/presence`) and shares the current track as
Discord Rich Presence using `LOCAL_ACTIVITY_UPDATE`.

- Loopback only: the manifest restricts network access to `127.0.0.1`.
- No `account-token` permission, no OAuth, no Discord user token.
- Dispatches only when the mapped activity changes and clears with `null` when
  playback stops, the bridge is unreachable, or the addon is disabled.
- Discord mobile only publishes activity while the Discord app is open in the
  foreground.

Reference scaffold only; not built or published. See the repository's
`COMPATIBILITY.md` and `integrations/LOCAL_BRIDGE.md`.
