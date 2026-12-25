import { describe, expect, it } from 'vitest';

import {
  buildNowPlayingSnapshot,
  isSamePresence,
  MAX_PRESENCE_TEXT_LENGTH,
  type DiscordPresenceSnapshot,
  type PresenceTrack,
} from '../src/activity';

const track: PresenceTrack = {
  title: '  Blue Monday  ',
  artists: [{ name: 'New Order' }, { name: '  Guest  ' }],
  album: { title: ' Power, Corruption & Lies ' },
  durationMs: 225_500,
};

describe('buildNowPlayingSnapshot', () => {
  it('maps track metadata and playing state into a host snapshot', () => {
    const snapshot = buildNowPlayingSnapshot({
      track,
      playback: { status: 'playing', seek: 42.9, duration: 225 },
      nowSeconds: 1_800_000_000,
    });

    expect(snapshot).toEqual({
      title: 'Blue Monday',
      artist: 'New Order, Guest',
      album: 'Power, Corruption & Lies',
      isPlaying: true,
      positionSeconds: 42,
      durationSeconds: 225,
      startedAt: 1_799_999_958,
    });
  });

  it('falls back to the track duration and clamps the position', () => {
    const snapshot = buildNowPlayingSnapshot({
      track: { title: 'Song', durationMs: 180_400 },
      playback: { status: 'playing', seek: 500, duration: 0 },
      nowSeconds: 1_000,
    });

    expect(snapshot?.durationSeconds).toBe(180);
    expect(snapshot?.positionSeconds).toBe(180);
    expect(snapshot?.startedAt).toBe(820);
  });

  it('omits timestamps and album when paused or missing', () => {
    const snapshot = buildNowPlayingSnapshot({
      track: {
        title: '   ',
        artists: [],
        album: { title: '   ' },
      },
      playback: { status: 'paused', seek: 10, duration: 30 },
      nowSeconds: 1_000,
    });

    expect(snapshot).toEqual({
      title: 'Unknown title',
      artist: 'Unknown artist',
      isPlaying: false,
      positionSeconds: 10,
      durationSeconds: 30,
    });
    expect('startedAt' in snapshot!).toBe(false);
    expect('album' in snapshot!).toBe(false);
  });

  it('returns null when stopped or without a current track', () => {
    expect(
      buildNowPlayingSnapshot({
        track,
        playback: { status: 'stopped', seek: 10, duration: 225 },
        nowSeconds: 1_000,
      }),
    ).toBeNull();
    expect(
      buildNowPlayingSnapshot({
        playback: { status: 'playing', seek: 10, duration: 225 },
        nowSeconds: 1_000,
      }),
    ).toBeNull();
    expect(
      buildNowPlayingSnapshot({
        track,
        playback: { status: 'unknown', seek: 10, duration: 225 },
        nowSeconds: 1_000,
      }),
    ).toBeNull();
  });

  it('keeps title, artist and album within the discord text limit', () => {
    const long = 'x'.repeat(MAX_PRESENCE_TEXT_LENGTH + 40);
    const snapshot = buildNowPlayingSnapshot({
      track: {
        title: `  ${long}  `,
        artists: [{ name: long }],
        album: { title: long },
      },
      playback: { status: 'playing', seek: 0, duration: 100 },
      nowSeconds: 1_000,
    });

    expect(snapshot?.title).toHaveLength(MAX_PRESENCE_TEXT_LENGTH);
    expect(snapshot?.artist).toHaveLength(MAX_PRESENCE_TEXT_LENGTH);
    expect(snapshot?.album).toHaveLength(MAX_PRESENCE_TEXT_LENGTH);
  });

  it('handles non-finite numbers without throwing', () => {
    const snapshot = buildNowPlayingSnapshot({
      track: { title: 'Song', durationMs: Number.NaN },
      playback: {
        status: 'playing',
        seek: Number.NaN,
        duration: Number.POSITIVE_INFINITY,
      },
      nowSeconds: 500,
    });

    expect(snapshot).toEqual({
      title: 'Song',
      artist: 'Unknown artist',
      isPlaying: true,
      positionSeconds: 0,
      startedAt: 500,
    });
  });
});

describe('isSamePresence', () => {
  const playing: DiscordPresenceSnapshot = {
    title: 'Blue Monday',
    artist: 'New Order',
    album: 'Power, Corruption & Lies',
    isPlaying: true,
    positionSeconds: 10,
    durationSeconds: 225,
    startedAt: 1_000,
  };

  it('treats natural playback ticks as the same presence', () => {
    expect(
      isSamePresence(playing, {
        ...playing,
        positionSeconds: 11,
        startedAt: 1_000,
      }),
    ).toBe(true);
    expect(
      isSamePresence(playing, {
        ...playing,
        positionSeconds: 12,
        startedAt: 1_001,
      }),
    ).toBe(true);
  });

  it('detects seeks, pauses and metadata changes', () => {
    expect(
      isSamePresence(playing, {
        ...playing,
        positionSeconds: 30,
        startedAt: 980,
      }),
    ).toBe(false);
    expect(
      isSamePresence(playing, {
        ...playing,
        isPlaying: false,
        positionSeconds: 10,
      }),
    ).toBe(false);
    expect(isSamePresence(playing, { ...playing, title: 'Temptation' })).toBe(
      false,
    );
    expect(isSamePresence(playing, { ...playing, album: undefined })).toBe(
      false,
    );
  });

  it('ignores missing versus empty album and small paused seeks', () => {
    const paused: DiscordPresenceSnapshot = {
      title: 'Blue Monday',
      artist: 'New Order',
      isPlaying: false,
      positionSeconds: 10,
      durationSeconds: 225,
    };
    expect(isSamePresence(paused, { ...paused, album: '' })).toBe(true);
    expect(isSamePresence(paused, { ...paused, positionSeconds: 12 })).toBe(
      true,
    );
    expect(isSamePresence(paused, { ...paused, positionSeconds: 20 })).toBe(
      false,
    );
  });
});
