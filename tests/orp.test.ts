import { describe, expect, it } from 'vitest';

import type { DiscordPresenceSnapshot } from '../src/activity';
import {
  ORP_MUSIC_TYPE,
  ORP_SONARIUM_PROVIDER,
  toOrpMusicPresence,
} from '../src/orp';

const snapshot: DiscordPresenceSnapshot = {
  title: 'Blue Monday',
  artist: 'New Order',
  album: 'Power, Corruption & Lies',
  artworkUrl: 'https://cdn.example.invalid/art.jpg',
  trackUrl: 'https://sonarium.example/track/1',
  buttons: [{ label: 'Get Sonarium', url: 'https://sonariumapp.github.io/' }],
  listeningStats: { summary: '1,250 plays' },
  isPlaying: true,
  positionSeconds: 30,
  durationSeconds: 225.9,
  startedAt: 1_800_000_000,
};

describe('ORP compatibility helper', () => {
  it('maps a playing snapshot to the old orp:music MusicPresence shape', () => {
    expect(toOrpMusicPresence(snapshot)).toEqual({
      type: ORP_MUSIC_TYPE,
      provider: ORP_SONARIUM_PROVIDER,
      track: {
        name: 'Blue Monday',
        length: 225,
        url: 'https://sonarium.example/track/1',
      },
      artist: {
        name: 'New Order',
      },
      artists: [{ name: 'New Order' }],
      status: 'PLAYING',
    });
    expect(ORP_MUSIC_TYPE).toBe('orp:music');
    expect(ORP_SONARIUM_PROVIDER).toBe('orp:music:sonarium');
  });

  it('maps paused snapshots and falls back to length 0 when duration is unknown', () => {
    expect(
      toOrpMusicPresence({
        ...snapshot,
        isPlaying: false,
        durationSeconds: undefined,
      }),
    ).toMatchObject({
      status: 'PAUSED',
      track: { name: 'Blue Monday', length: 0 },
    });
  });

  it('returns null when nothing is playing', () => {
    expect(toOrpMusicPresence(null)).toBeNull();
    expect(toOrpMusicPresence(undefined)).toBeNull();
  });

  it('only emits valid HTTPS track/artist URLs', () => {
    const httpOnly = toOrpMusicPresence({
      ...snapshot,
      trackUrl: 'http://sonarium.example/track/1',
    });
    expect(httpOnly?.track).not.toHaveProperty('url');
    expect(httpOnly?.artist).not.toHaveProperty('url');

    const invalid = toOrpMusicPresence(snapshot, {
      trackUrl: 'javascript:alert(1)',
      artistUrl: 'not a url',
    });
    expect(invalid?.track).not.toHaveProperty('url');
    expect(invalid?.artist).not.toHaveProperty('url');

    const httpsArtist = toOrpMusicPresence(snapshot, {
      artistUrl: 'https://sonarium.example/artist/1',
      provider: 'orp:music:custom',
    });
    expect(httpsArtist?.provider).toBe('orp:music:custom');
    expect(httpsArtist?.artist.url).toBe('https://sonarium.example/artist/1');
    expect(httpsArtist?.artists).toEqual([
      { name: 'New Order', url: 'https://sonarium.example/artist/1' },
    ]);
  });
});
