import { describe, expect, it } from 'vitest';

import {
  buildPresenceLinks,
  MAX_FIELD_URL_LENGTH,
  normalizePresenceLinkService,
} from '../src/links';

const track = {
  title: 'Follow The Reaper',
  artists: [{ name: 'Children Of Bodom' }],
  album: { title: 'Follow The Reaper' },
};

describe('presence links', () => {
  it('builds MusicBrainz search links with song and album on the same release page', () => {
    const links = buildPresenceLinks(track, 'musicbrainz');
    expect(links.artistUrl).toBe(
      'https://musicbrainz.org/search?query=artist%3A%22Children%20Of%20Bodom%22&type=artist',
    );
    expect(links.albumUrl).toBe(
      'https://musicbrainz.org/search?query=release%3A%22Follow%20The%20Reaper%22%20AND%20artist%3A%22Children%20Of%20Bodom%22&type=release',
    );
    expect(links.trackUrl).toBe(links.albumUrl);
    for (const url of Object.values(links)) {
      expect(url!.length).toBeLessThanOrEqual(MAX_FIELD_URL_LENGTH);
    }
  });

  it('builds Discogs search links and keeps the song on the album search', () => {
    const links = buildPresenceLinks(track, 'discogs');
    expect(links.artistUrl).toBe(
      'https://www.discogs.com/search/?q=Children%20Of%20Bodom&type=artist',
    );
    expect(links.albumUrl).toBe(
      'https://www.discogs.com/search/?q=Children%20Of%20Bodom%20Follow%20The%20Reaper&type=release',
    );
    expect(links.trackUrl).toBe(links.albumUrl);
  });

  it('falls back to a recording/track search when no album is known', () => {
    const mb = buildPresenceLinks(
      { title: 'Follow The Reaper', artists: [{ name: 'Children Of Bodom' }] },
      'musicbrainz',
    );
    expect('albumUrl' in mb).toBe(false);
    expect(mb.trackUrl).toContain('type=recording');
    const discogs = buildPresenceLinks(
      { title: 'Follow The Reaper', artists: [{ name: 'Children Of Bodom' }] },
      'discogs',
    );
    expect('albumUrl' in discogs).toBe(false);
    expect(discogs.trackUrl).toContain('type=release');
  });

  it('omits links when disabled, missing metadata or over the Discord field limit', () => {
    expect(buildPresenceLinks(track, 'off')).toEqual({});
    expect(buildPresenceLinks(null, 'musicbrainz')).toEqual({});
    expect(
      buildPresenceLinks({ title: 'x'.repeat(200), artists: [{ name: 'y'.repeat(200) }] }, 'musicbrainz').trackUrl,
    ).toBeUndefined();
    expect(normalizePresenceLinkService('discogs')).toBe('discogs');
    expect(normalizePresenceLinkService('off')).toBe('off');
    expect(normalizePresenceLinkService('bogus')).toBe('musicbrainz');
    expect(normalizePresenceLinkService(undefined)).toBe('musicbrainz');
  });
});
