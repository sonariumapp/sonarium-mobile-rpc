import { describe, expect, it } from 'vitest';

import {
  buildNowPlayingSnapshot,
  formatListeningSummary,
  isSamePresence,
  MAX_BUTTON_LABEL_LENGTH,
  MAX_BUTTON_URL_LENGTH,
  MAX_LISTENING_SUMMARY_LENGTH,
  MAX_PRESENCE_TEXT_LENGTH,
  normalizePresenceButtons,
  pickTrackArtworkUrl,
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

  it('includes valid track artwork only', () => {
    expect(
      pickTrackArtworkUrl({
        artwork: {
          items: [
            { url: 'javascript:alert(1)' },
            { url: 'https://cdn.example.invalid/cover.jpg' },
          ],
        },
      }),
    ).toBe('https://cdn.example.invalid/cover.jpg');
    expect(
      pickTrackArtworkUrl({
        artwork: { items: [{ url: 'https://example.com/art.png' }] },
      }),
    ).toBe('https://example.com/art.png');
    expect(
      pickTrackArtworkUrl({
        artwork: {
          items: [
            { url: 'file:///sdcard/cover.jpg' },
            { url: 'http://' },
            { url: null },
          ],
        },
      }),
    ).toBeUndefined();
    expect(pickTrackArtworkUrl({ artwork: { items: [] } })).toBeUndefined();
    expect(pickTrackArtworkUrl({ artwork: null })).toBeUndefined();
  });

  it('adds validated artwork, buttons and listening stats to the snapshot', () => {
    const snapshot = buildNowPlayingSnapshot({
      track: {
        title: 'Song',
        artists: [{ name: 'Artist' }],
        artwork: { items: [{ url: 'https://cdn.example.invalid/art.jpg' }] },
      },
      playback: { status: 'playing', seek: 5, duration: 60 },
      nowSeconds: 1_000,
      buttons: [
        { label: '  Get Sonarium  ', url: 'https://sonariumapp.github.io/' },
        {
          label: 'y'.repeat(50),
          url: 'https://example.com/two',
        },
        { label: 'Script', url: 'javascript:alert(1)' },
        { label: 'Duplicate', url: 'https://example.com/ignored-third' },
      ],
      listeningStats: {
        summary: '  1,250   plays  ',
        totalPlays: 1250,
        artistPlays: 12.9,
      },
    });

    expect(snapshot).toMatchObject({
      artworkUrl: 'https://cdn.example.invalid/art.jpg',
      buttons: [
        { label: 'Get Sonarium', url: 'https://sonariumapp.github.io/' },
        { label: 'y'.repeat(MAX_BUTTON_LABEL_LENGTH), url: 'https://example.com/two' },
      ],
      listeningStats: {
        summary: '1,250 plays',
        totalPlays: 1250,
        artistPlays: 12,
      },
    });
    expect('trackUrl' in snapshot!).toBe(false);

    const truncated = buildNowPlayingSnapshot({
      track: { title: 'Song', artists: [] },
      playback: { status: 'playing', seek: 0, duration: 60 },
      nowSeconds: 1_000,
      buttons: [
        {
          label: 'x'.repeat(50),
          url: 'https://example.com/one',
        },
        { label: 'two', url: 'https://example.com/two' },
      ],
    });
    expect(truncated?.buttons).toEqual([
      { label: 'x'.repeat(MAX_BUTTON_LABEL_LENGTH), url: 'https://example.com/one' },
      { label: 'two', url: 'https://example.com/two' },
    ]);

    const trackUrl = buildNowPlayingSnapshot({
      track: { title: 'Song', artists: [] },
      playback: { status: 'paused', seek: 0, duration: 60 },
      nowSeconds: 1_000,
      trackUrl: 'https://sonarium.example/track/1',
    });
    expect(trackUrl?.trackUrl).toBe('https://sonarium.example/track/1');
    expect(
      buildNowPlayingSnapshot({
        track: { title: 'Song', artists: [] },
        playback: { status: 'paused', seek: 0, duration: 60 },
        nowSeconds: 1_000,
        trackUrl: 'javascript:alert(1)',
      })?.trackUrl,
    ).toBeUndefined();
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

describe('listening summary and buttons helpers', () => {
  it('takes the first line after the first colon and clamps to 64 chars', () => {
    expect(
      formatListeningSummary(
        'All time: 1,250 plays · 42 artists\nTop artist: New Order',
      ),
    ).toBe('1,250 plays · 42 artists');
    expect(formatListeningSummary('No colon summary\nSecond line')).toBe(
      'No colon summary',
    );
    expect(formatListeningSummary('Summary:\nFallback line')).toBeUndefined();
    expect(formatListeningSummary('  \n  ')).toBeUndefined();
    expect(formatListeningSummary(null)).toBeUndefined();
    expect(formatListeningSummary(`All time: ${'x'.repeat(100)}`)).toHaveLength(
      MAX_LISTENING_SUMMARY_LENGTH,
    );
  });

  it('filters invalid and extra buttons', () => {
    expect(
      normalizePresenceButtons([
        { label: '', url: 'https://example.com/one' },
        { label: 'No url', url: '   ' },
        { label: 'Bad', url: 'ftp://example.com/file' },
        { label: 'Two', url: 'https://example.com/two' },
        { label: 'Three', url: 'https://example.com/three' },
      ]),
    ).toEqual([
      { label: 'Sonarium', url: 'https://example.com/one' },
      { label: 'Two', url: 'https://example.com/two' },
    ]);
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

  it('detects artwork, button, track link and listening-stats changes', () => {
    const withExtras: DiscordPresenceSnapshot = {
      ...playing,
      artworkUrl: 'https://cdn.example.invalid/art.jpg',
      trackUrl: 'https://sonarium.example/track/1',
      buttons: [{ label: 'Get Sonarium', url: 'https://sonariumapp.github.io/' }],
      listeningStats: { summary: '1,250 plays' },
    };
    expect(isSamePresence(withExtras, { ...withExtras })).toBe(true);
    expect(
      isSamePresence(withExtras, {
        ...withExtras,
        artworkUrl: 'https://cdn.example.invalid/other.jpg',
      }),
    ).toBe(false);
    expect(
      isSamePresence(withExtras, {
        ...withExtras,
        trackUrl: undefined,
      }),
    ).toBe(false);
    expect(
      isSamePresence(withExtras, {
        ...withExtras,
        buttons: [{ label: 'Other', url: 'https://example.com' }],
      }),
    ).toBe(false);
    expect(
      isSamePresence(withExtras, {
        ...withExtras,
        listeningStats: { summary: '1,251 plays' },
      }),
    ).toBe(false);
    expect(
      isSamePresence(withExtras, {
        ...withExtras,
        listeningStats: undefined,
      }),
    ).toBe(false);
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
