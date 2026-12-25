export const MAX_PRESENCE_TEXT_LENGTH = 128;
export const SEEK_TOLERANCE_SECONDS = 3;

export type PresenceArtist = { name?: string | null } | null | undefined;

export type PresenceTrack = {
  title?: string | null;
  artists?: ReadonlyArray<PresenceArtist> | null;
  album?: { title?: string | null } | null;
  durationMs?: number | null;
};

export type PlaybackSnapshot = {
  status?: string | null;
  seek?: number | null;
  duration?: number | null;
};

/** Payload accepted by the host's api.DiscordPresence.setNowPlaying(). */
export type DiscordPresenceSnapshot = {
  title: string;
  artist: string;
  album?: string;
  isPlaying: boolean;
  positionSeconds?: number;
  durationSeconds?: number;
  /** Unix seconds where track position 0 happened; only present while playing. */
  startedAt?: number;
};

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const clampText = (value: string, max = MAX_PRESENCE_TEXT_LENGTH): string => {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : value;
};

const positiveSeconds = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : undefined;
};

export const formatTrackArtists = (
  track: PresenceTrack | null | undefined,
): string => {
  const names = (track?.artists ?? [])
    .map((artist) => text(artist?.name))
    .filter((name) => name.length > 0);
  return names.join(', ');
};

/**
 * Maps a Sonarium track and playback state to the semantic presence payload.
 * Returns null when nothing should be shown (stopped or no current track).
 */
export const buildNowPlayingSnapshot = (input: {
  track?: PresenceTrack | null;
  playback?: PlaybackSnapshot | null;
  nowSeconds?: number;
}): DiscordPresenceSnapshot | null => {
  const { track, playback } = input;
  if (!track) {
    return null;
  }
  const status = playback?.status;
  if (status !== 'playing' && status !== 'paused') {
    return null;
  }
  const isPlaying = status === 'playing';
  const title = clampText(text(track.title) || 'Unknown title');
  const artist = clampText(formatTrackArtists(track) || 'Unknown artist');
  const album = clampText(text(track.album?.title));
  const durationFromPlayback = positiveSeconds(playback?.duration);
  const durationFromTrack = positiveSeconds(
    typeof track.durationMs === 'number' ? track.durationMs / 1000 : undefined,
  );
  const durationSeconds = durationFromPlayback ?? durationFromTrack;
  const rawSeek =
    typeof playback?.seek === 'number' &&
    Number.isFinite(playback.seek) &&
    playback.seek > 0
      ? Math.floor(playback.seek)
      : 0;
  const positionSeconds =
    durationSeconds === undefined
      ? rawSeek
      : Math.min(rawSeek, durationSeconds);
  const nowSeconds =
    typeof input.nowSeconds === 'number' && Number.isFinite(input.nowSeconds)
      ? Math.floor(input.nowSeconds)
      : Math.floor(Date.now() / 1000);

  return {
    title,
    artist,
    ...(album ? { album } : {}),
    isPlaying,
    positionSeconds,
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(isPlaying ? { startedAt: nowSeconds - positionSeconds } : {}),
  };
};

/**
 * True when two snapshots describe the same Discord presence. Natural playback
 * ticks move the playhead but keep startedAt stable, so they do not count as a
 * change; seeks and position changes larger than the tolerance do.
 */
export const isSamePresence = (
  a: DiscordPresenceSnapshot,
  b: DiscordPresenceSnapshot,
  toleranceSeconds = SEEK_TOLERANCE_SECONDS,
): boolean => {
  if (
    a.title !== b.title ||
    a.artist !== b.artist ||
    (a.album ?? '') !== (b.album ?? '') ||
    a.isPlaying !== b.isPlaying ||
    (a.durationSeconds ?? 0) !== (b.durationSeconds ?? 0)
  ) {
    return false;
  }
  if (a.isPlaying) {
    if (a.startedAt !== undefined && b.startedAt !== undefined) {
      return Math.abs(a.startedAt - b.startedAt) <= toleranceSeconds;
    }
    if (a.startedAt !== undefined || b.startedAt !== undefined) {
      return false;
    }
  }
  return (
    Math.abs((a.positionSeconds ?? 0) - (b.positionSeconds ?? 0)) <=
    toleranceSeconds
  );
};
