import { describe, expect, it } from 'vitest';

import type { NuclearPluginAPI, PlaybackState } from '@nuclearplayer/plugin-sdk';

import { HOST_UNSUPPORTED_MESSAGE } from '../src/discord';
import { buildPresenceLinks } from '../src/links';
import {
  createMobileRpcPlugin,
  DEFAULT_BUTTON_LABEL,
  DEFAULT_BUTTON_URL,
  FLUXER_STATUS_OFF,
  RETRY_INTERVAL_MS,
  SETTING_BUTTON2_LABEL,
  SETTING_BUTTON2_URL,
  SETTING_BUTTON_LABEL,
  SETTING_BUTTON_URL,
  SETTING_ENABLED,
  SETTING_ENDPOINT,
  SETTING_LINK_SERVICE,
  SETTING_FLUXER_ENABLED,
  SETTING_FLUXER_STATUS,
  SETTING_FLUXER_TOKEN,
  SETTING_STATUS,
  SETTING_STOAT_ENABLED,
  SETTING_STOAT_STATUS,
  SETTING_STOAT_TOKEN,
  STOAT_STATUS_OFF,
  STATUS_ACTIVE,
  STATUS_DISABLED,
  STATUS_ERROR_PREFIX,
  STATUS_OFF,
  STATUS_PAUSED,
  STATUS_WAITING,
} from '../src/index';
import {
  createHarness,
  makeQueueItem,
  makeTrack,
  settle,
  type FakeOptions,
} from './helpers';

const PLAYING: PlaybackState = { status: 'playing', seek: 30, duration: 225 };
const defaultLinks = () => buildPresenceLinks(makeTrack() as never, 'musicbrainz');
const ALLOWED_WIDGETS = ['toggle', 'text', 'password', 'textarea', 'info', 'select'];

const setup = async (options: FakeOptions = {}) => {
  const harness = createHarness(options);
  const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
  await plugin.onEnable!(harness.api);
  return { harness, plugin };
};

const startPlaying = async () => {
  const harness = createHarness({
    currentItem: makeQueueItem('q1'),
    playback: PLAYING,
  });
  const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
  await plugin.onEnable!(harness.api);
  await harness.setEnabled(true);
  await settle();
  return { harness, plugin };
};

describe('settings and diagnostics', () => {
  it('registers off-by-default settings using sdk-valid widgets only', async () => {
    const { harness } = await setup();

    expect(harness.state.definitions.map((definition) => definition.id)).toEqual([
      SETTING_ENABLED,
      SETTING_STATUS,
      SETTING_ENDPOINT,
      SETTING_BUTTON_LABEL,
      SETTING_BUTTON_URL,
      SETTING_BUTTON2_LABEL,
      SETTING_BUTTON2_URL,
      SETTING_LINK_SERVICE,
      SETTING_FLUXER_ENABLED,
      SETTING_FLUXER_TOKEN,
      SETTING_FLUXER_STATUS,
      SETTING_STOAT_ENABLED,
      SETTING_STOAT_TOKEN,
      SETTING_STOAT_STATUS,
    ]);
    const enabled = harness.state.definitions.find(
      (definition) => definition.id === SETTING_ENABLED,
    );
    expect(enabled).toMatchObject({
      kind: 'boolean',
      default: false,
      widget: { type: 'toggle' },
    });
    expect(
      harness.state.definitions.find(
        (definition) => definition.id === SETTING_LINK_SERVICE,
      ),
    ).toMatchObject({
      kind: 'enum',
      default: 'musicbrainz',
      widget: { type: 'select' },
    });
    expect(
      harness.state.definitions.find(
        (definition) => definition.id === SETTING_BUTTON_LABEL,
      ),
    ).toMatchObject({
      kind: 'string',
      default: DEFAULT_BUTTON_LABEL,
      widget: { type: 'text' },
    });
    expect(
      harness.state.definitions.find(
        (definition) => definition.id === SETTING_BUTTON_URL,
      ),
    ).toMatchObject({
      kind: 'string',
      default: DEFAULT_BUTTON_URL,
      widget: { type: 'text' },
    });
    expect(
      harness.state.definitions.find(
        (definition) => definition.id === SETTING_FLUXER_TOKEN,
      ),
    ).toMatchObject({
      kind: 'string',
      default: '',
      widget: { type: 'password' },
    });
    expect(
      harness.state.definitions.find(
        (definition) => definition.id === SETTING_STOAT_TOKEN,
      ),
    ).toMatchObject({
      kind: 'string',
      default: '',
      widget: { type: 'password' },
    });
    expect(harness.setting(SETTING_FLUXER_ENABLED)).toBe(false);
    expect(harness.setting(SETTING_STOAT_ENABLED)).toBe(false);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toBe(FLUXER_STATUS_OFF);
    expect(harness.setting(SETTING_STOAT_STATUS)).toBe(STOAT_STATUS_OFF);
    for (const definition of harness.state.definitions) {
      expect(ALLOWED_WIDGETS).toContain(
        'widget' in definition ? definition.widget?.type : undefined,
      );
    }

    expect(harness.state.playbackSubscribeCount).toBe(0);
    expect(harness.state.queueSubscribeCount).toBe(0);
    expect(harness.setCalls()).toHaveLength(0);
    expect(harness.clearCalls()).toBe(0);
    expect(harness.statusCalls()).toBe(1);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_OFF);
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      'discord-social-sdk/1.10 (android)',
    );
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      'app 1038970224050962582',
    );
    expect(harness.setting(SETTING_ENDPOINT)).toContain('connected');
  });

  it('shows the unsupported status when the host API is missing', async () => {
    const harness = createHarness({
      host: 'missing',
      currentItem: makeQueueItem('q1'),
      playback: PLAYING,
    });
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });

    await expect(plugin.onEnable!(harness.api)).resolves.toBeUndefined();
    await harness.setEnabled(true);
    await settle();

    expect(harness.setting(SETTING_STATUS)).toContain(
      HOST_UNSUPPORTED_MESSAGE,
    );
    expect(harness.setting(SETTING_STATUS)).toContain('Unavailable');
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      HOST_UNSUPPORTED_MESSAGE,
    );
    expect(harness.state.playbackSubscribeCount).toBe(0);
    expect(harness.state.queueSubscribeCount).toBe(0);
    expect(harness.setCalls()).toHaveLength(0);
    expect(harness.totalHostCalls()).toBe(0);
  });

  it('shows the unsupported status when getStatus reports unavailable', async () => {
    const { harness } = await setup({ host: 'unavailable' });
    await harness.setEnabled(true);
    await settle();

    const status = harness.setting(SETTING_STATUS);
    expect(status).toContain(HOST_UNSUPPORTED_MESSAGE);
    expect(status).toContain('native Discord bridge is not compiled');
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      HOST_UNSUPPORTED_MESSAGE,
    );
    expect(harness.setCalls()).toHaveLength(0);
    expect(harness.state.playbackSubscribeCount).toBe(0);
    expect(harness.state.queueSubscribeCount).toBe(0);
  });

  it('parses and displays installed, signed-in and connecting host states', async () => {
    const missingApp = await setup({
      status: {
        installed: false,
        connected: false,
        signedIn: false,
        reason: 'com.discord is not installed',
      },
    });
    await missingApp.harness.setEnabled(true);
    await settle();
    expect(missingApp.harness.setting(SETTING_STATUS)).toBe(
      'Unavailable — Discord app is not installed (com.discord is not installed).',
    );
    expect(missingApp.harness.setting(SETTING_ENDPOINT)).toContain(
      'Discord app not installed',
    );
    expect(missingApp.harness.setting(SETTING_ENDPOINT)).toContain(
      'com.discord is not installed',
    );

    const signedOut = await setup({
      status: {
        installed: true,
        connected: false,
        signedIn: false,
        reason: 'open Discord and sign in',
      },
    });
    await signedOut.harness.setEnabled(true);
    await settle();
    expect(signedOut.harness.setting(SETTING_STATUS)).toBe(
      'Unavailable — Discord app is not signed in (open Discord and sign in).',
    );
    expect(signedOut.harness.setting(SETTING_ENDPOINT)).toContain(
      'Discord app not signed in',
    );
    expect(signedOut.harness.setting(SETTING_ENDPOINT)).toContain(
      'open Discord and sign in',
    );

    const connecting = await setup({
      status: {
        installed: true,
        connected: false,
        signedIn: true,
        reason: 'binding com.discord Binder service',
      },
    });
    await connecting.harness.setEnabled(true);
    await settle();
    expect(connecting.harness.setting(SETTING_STATUS)).toBe(
      'Connecting — waiting for Discord (binding com.discord Binder service).',
    );
    expect(connecting.harness.setting(SETTING_ENDPOINT)).toContain(
      'binding com.discord Binder service',
    );
  });

  it('shows the host reason while available and connected', async () => {
    const { harness } = await setup({
      status: { reason: 'Discord app in foreground' },
    });
    await harness.setEnabled(true);
    await settle();
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      'Discord app in foreground',
    );
  });

  it('treats a throwing getStatus as unavailable instead of crashing', async () => {
    const harness = createHarness();
    harness.state.failStatus = new Error('bridge crashed');
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });

    await expect(plugin.onEnable!(harness.api)).resolves.toBeUndefined();
    await harness.setEnabled(true);
    await settle();

    expect(harness.setting(SETTING_STATUS)).toContain(
      HOST_UNSUPPORTED_MESSAGE,
    );
    expect(harness.setting(SETTING_STATUS)).toContain('bridge crashed');
    expect(harness.setCalls()).toHaveLength(0);
  });
});

describe('playback transitions', () => {
  it('publishes on play, updates pause and resume, and clears on stop', async () => {
    const { harness } = await startPlaying();

    expect(harness.setCalls()).toHaveLength(1);
    expect(harness.setCalls()[0]).toEqual({
      title: 'Blue Monday',
      artist: 'New Order',
      album: 'Power, Corruption & Lies',
      buttons: [{ label: DEFAULT_BUTTON_LABEL, url: DEFAULT_BUTTON_URL }],
      ...defaultLinks(),
      isPlaying: true,
      positionSeconds: 30,
      durationSeconds: 225,
      startedAt: Math.floor(harness.state.nowMs / 1000) - 30,
    });
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
    expect(harness.setting(SETTING_ENDPOINT)).toContain('connected');

    // A natural playback tick must not hit the host at all.
    const callsBeforeTick = harness.totalHostCalls();
    harness.advance(1_000);
    harness.emitPlayback({ status: 'playing', seek: 31, duration: 225 });
    await settle();
    expect(harness.setCalls()).toHaveLength(1);
    expect(harness.totalHostCalls()).toBe(callsBeforeTick);

    // A seek jump updates the presence timestamp.
    harness.advance(1_000);
    harness.emitPlayback({ status: 'playing', seek: 120, duration: 225 });
    await settle();
    expect(harness.setCalls()).toHaveLength(2);
    expect(harness.setCalls()[1].positionSeconds).toBe(120);
    expect(harness.setCalls()[1].startedAt).toBe(
      Math.floor(harness.state.nowMs / 1000) - 120,
    );

    // Pause keeps presence but drops timestamps.
    harness.advance(1_000);
    harness.emitPlayback({ status: 'paused', seek: 121, duration: 225 });
    await settle();
    expect(harness.setCalls()).toHaveLength(3);
    const paused = harness.setCalls()[2];
    expect(paused).toEqual({
      title: 'Blue Monday',
      artist: 'New Order',
      album: 'Power, Corruption & Lies',
      buttons: [{ label: DEFAULT_BUTTON_LABEL, url: DEFAULT_BUTTON_URL }],
      ...defaultLinks(),
      isPlaying: false,
      positionSeconds: 121,
      durationSeconds: 225,
    });
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_PAUSED);
    expect(STATUS_PAUSED).toBe(
      'Paused — presence kept without timers.',
    );

    // Resume recomputes startedAt from the current position.
    harness.advance(5_000);
    harness.emitPlayback({ status: 'playing', seek: 121, duration: 225 });
    await settle();
    expect(harness.setCalls()).toHaveLength(4);
    expect(harness.setCalls()[3]).toMatchObject({
      isPlaying: true,
      positionSeconds: 121,
      startedAt: Math.floor(harness.state.nowMs / 1000) - 121,
    });
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);

    // Stop clears once.
    harness.advance(1_000);
    harness.emitPlayback({ status: 'stopped', seek: 122, duration: 225 });
    await settle();
    expect(harness.clearCalls()).toBe(1);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_WAITING);

    harness.emitPlayback({ status: 'stopped', seek: 0, duration: 225 });
    await settle();
    expect(harness.clearCalls()).toBe(1);
  });

  it('sends a new snapshot when the current queue item changes', async () => {
    const { harness } = await startPlaying();

    harness.setCurrentItem(
      makeQueueItem(
        'q2',
        makeTrack({
          title: 'Temptation',
          artists: [{ name: 'New Order', roles: [] }],
          album: { title: 'Substance' },
        }),
      ),
    );
    await settle();

    expect(harness.setCalls()).toHaveLength(2);
    expect(harness.setCalls()[1]).toMatchObject({
      title: 'Temptation',
      artist: 'New Order',
      album: 'Substance',
      isPlaying: true,
    });
  });

  it('clears when playback starts already stopped with no track', async () => {
    const harness = createHarness({ currentItem: makeQueueItem('q1') });
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();

    expect(harness.setCalls()).toHaveLength(0);
    expect(harness.clearCalls()).toBe(0);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_WAITING);
  });

  it('clears presence while the current queue item is loading', async () => {
    const { harness } = await startPlaying();
    expect(harness.setCalls()).toHaveLength(1);

    harness.setCurrentItem({
      ...makeQueueItem('q2', makeTrack({ title: 'Temptation' })),
      status: 'loading',
    } as never);
    await settle();

    expect(harness.clearCalls()).toBe(1);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_WAITING);

    harness.setCurrentItem(
      makeQueueItem(
        'q2',
        makeTrack({ title: 'Temptation', album: { title: 'Substance' } }),
      ),
    );
    await settle();

    expect(harness.setCalls()).toHaveLength(2);
    expect(harness.setCalls()[1]).toMatchObject({
      title: 'Temptation',
      artist: 'New Order',
      isPlaying: true,
    });
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });
});

describe('presence extras', () => {
  it('includes valid track artwork, buttons and entity links without listening stats', async () => {
    const harness = createHarness({
      currentItem: makeQueueItem(
        'q1',
        makeTrack({
          artwork: {
            items: [
              { url: 'javascript:alert(1)' },
              { url: 'https://cdn.example.invalid/cover.jpg' },
            ],
          },
        }),
      ),
      playback: PLAYING,
    });
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();

    const snapshot = harness.setCalls()[0];
    expect(snapshot.artworkUrl).toBe(
      'https://cdn.example.invalid/cover.jpg',
    );
    expect(snapshot.buttons).toEqual([
      { label: DEFAULT_BUTTON_LABEL, url: DEFAULT_BUTTON_URL },
    ]);
    expect('listeningStats' in snapshot).toBe(false);
    expect(snapshot.trackUrl).toBe(snapshot.albumUrl);
    expect(snapshot.artistUrl).toContain('musicbrainz.org');
    expect(snapshot.albumUrl).toContain('musicbrainz.org');
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });

  it('omits invalid artwork URLs without failing the presence update', async () => {
    const harness = createHarness({
      currentItem: makeQueueItem(
        'q1',
        makeTrack({
          artwork: {
            items: [
              { url: 'file:///sdcard/cover.jpg' },
              { url: 'not a url' },
            ],
          },
        }),
      ),
      playback: PLAYING,
    });
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();

    expect(harness.setCalls()).toHaveLength(1);
    expect('artworkUrl' in harness.setCalls()[0]).toBe(false);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });

  it('filters button settings and updates presence when they change', async () => {
    const { harness } = await startPlaying();

    await harness.api.Settings.set(SETTING_BUTTON2_LABEL, 'Second');
    await harness.api.Settings.set(
      SETTING_BUTTON2_URL,
      'https://example.com/two',
    );
    await settle();
    expect(harness.setCalls().at(-1)?.buttons).toEqual([
      { label: DEFAULT_BUTTON_LABEL, url: DEFAULT_BUTTON_URL },
      { label: 'Second', url: 'https://example.com/two' },
    ]);

    await harness.api.Settings.set(SETTING_BUTTON_URL, '');
    await settle();
    expect(harness.setCalls().at(-1)?.buttons).toEqual([
      { label: 'Second', url: 'https://example.com/two' },
    ]);

    await harness.api.Settings.set(
      SETTING_BUTTON_URL,
      'https://example.com/one',
    );
    await harness.api.Settings.set(SETTING_BUTTON_LABEL, 'x'.repeat(50));
    await settle();
    expect(harness.setCalls().at(-1)?.buttons?.[0]).toEqual({
      label: 'x'.repeat(32),
      url: 'https://example.com/one',
    });

    await harness.api.Settings.set(SETTING_BUTTON_URL, 'javascript:alert(1)');
    await settle();
    expect(harness.setCalls().at(-1)?.buttons).toEqual([
      { label: 'Second', url: 'https://example.com/two' },
    ]);

    await harness.api.Settings.set(
      SETTING_BUTTON2_URL,
      `https://example.com/${'a'.repeat(520)}`,
    );
    await settle();
    expect('buttons' in (harness.setCalls().at(-1) ?? {})).toBe(false);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });

  it('switches entity links between MusicBrainz, Discogs and off', async () => {
    const { harness } = await startPlaying();
    const first = harness.setCalls()[0];
    expect(first.trackUrl).toBe(first.albumUrl);
    expect(first.artistUrl).toContain('musicbrainz.org');

    await harness.api.Settings.set(SETTING_LINK_SERVICE, 'discogs');
    await settle();
    const discogs = harness.setCalls().at(-1)!;
    expect(discogs.artistUrl).toContain('discogs.com/search/');
    expect(discogs.albumUrl).toContain('discogs.com/search/');
    expect(discogs.trackUrl).toBe(discogs.albumUrl);
    expect('listeningStats' in discogs).toBe(false);

    await harness.api.Settings.set(SETTING_LINK_SERVICE, 'off');
    await settle();
    const off = harness.setCalls().at(-1)!;
    expect('artistUrl' in off).toBe(false);
    expect('albumUrl' in off).toBe(false);
    expect('trackUrl' in off).toBe(false);

    await harness.api.Settings.set(SETTING_LINK_SERVICE, 'not-a-service');
    await settle();
    expect(harness.setCalls().at(-1)?.artistUrl).toContain('musicbrainz.org');
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });

  it('reports ownership informationally and never shows an ownership error', async () => {
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: PLAYING,
      status: { ownerPluginId: 'other-plugin' },
    });
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
    expect(harness.setting(SETTING_ENDPOINT)).toContain(
      'owned by other-plugin',
    );

    const conflict = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: PLAYING,
      status: { ownerPluginId: 'other-plugin' },
    });
    conflict.state.failSet = Object.assign(
      new Error('Discord presence is owned by another plugin'),
      { code: 'discord-presence-owned' },
    );
    const conflictPlugin = createMobileRpcPlugin({
      now: () => conflict.state.nowMs,
    });
    await conflictPlugin.onEnable!(conflict.api);
    await conflict.setEnabled(true);
    await settle();
    expect(conflict.setting(SETTING_STATUS)).not.toContain(STATUS_ERROR_PREFIX);
    expect(conflict.setting(SETTING_STATUS)).toBe(STATUS_WAITING);
    expect(conflict.setting(SETTING_ENDPOINT)).toContain(
      'owned by other-plugin',
    );
  });
});

describe('failures and recovery', () => {
  it('surfaces a set failure and retries after the backoff', async () => {
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: PLAYING,
    });
    harness.state.failSet = new Error('Discord app not reachable');
    const plugin = createMobileRpcPlugin({ now: () => harness.state.nowMs });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();

    expect(harness.setCalls()).toHaveLength(1);
    expect(harness.setting(SETTING_STATUS)).toBe(
      `${STATUS_ERROR_PREFIX}Discord app not reachable`,
    );

    // Same snapshot inside the backoff window: no retry.
    harness.state.failSet = null;
    harness.advance(2_000);
    harness.emitPlayback({ status: 'playing', seek: 32, duration: 225 });
    await settle();
    expect(harness.setCalls()).toHaveLength(1);

    // After the backoff a sync for the same presence retries and recovers.
    harness.advance(RETRY_INTERVAL_MS);
    harness.emitPlayback({ status: 'playing', seek: 47, duration: 225 });
    harness.setCurrentItem(makeQueueItem('q1'));
    await settle();
    expect(harness.setCalls()).toHaveLength(2);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });

  it('schedules a retry timer for failed snapshots and clears it on disable', async () => {
    const timers: Array<{ id: number; fn: () => void; ms: number }> = [];
    let nextId = 0;
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: PLAYING,
    });
    harness.state.failSet = new Error('Discord app not reachable');
    const plugin = createMobileRpcPlugin({
      now: () => harness.state.nowMs,
      setTimer: (fn, ms) => {
        nextId += 1;
        timers.push({ id: nextId, fn, ms });
        return nextId;
      },
      clearTimer: (id) => {
        const index = timers.findIndex((timer) => timer.id === id);
        if (index >= 0) {
          timers.splice(index, 1);
        }
      },
    });
    await plugin.onEnable!(harness.api);
    await harness.setEnabled(true);
    await settle();

    expect(harness.setCalls()).toHaveLength(1);
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(RETRY_INTERVAL_MS);

    // Timer fires after the backoff and retries the same snapshot.
    harness.state.failSet = null;
    harness.advance(RETRY_INTERVAL_MS);
    const retry = timers.shift()!;
    retry.fn();
    await settle();
    expect(harness.setCalls()).toHaveLength(2);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
    expect(timers).toHaveLength(0);

    // A new failure schedules a timer that is cleared when disabling.
    harness.state.failSet = new Error('Discord app not reachable');
    harness.advance(1_000);
    harness.emitPlayback({ status: 'playing', seek: 120, duration: 225 });
    await settle();
    expect(timers).toHaveLength(1);
    await harness.setEnabled(false);
    await settle();
    expect(timers).toHaveLength(0);
  });

  it('keeps clear errors visible and retries clear on cleanup', async () => {
    const { harness, plugin } = await startPlaying();
    harness.state.failClear = new Error('Discord app unreachable');
    await harness.setEnabled(false);
    await settle();

    expect(harness.clearCalls()).toBe(1);
    expect(harness.setting(SETTING_STATUS)).toBe(
      `${STATUS_ERROR_PREFIX}Discord app unreachable`,
    );

    await plugin.onDisable!(harness.api);
    expect(harness.clearCalls()).toBe(2);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_DISABLED);
  });
});

describe('cleanup and lifecycle', () => {
  it('unsubscribes and clears on disable, and unload is idempotent', async () => {
    const { harness, plugin } = await startPlaying();
    expect(harness.state.playbackListeners.size).toBe(1);
    expect(harness.state.currentItemListeners.size).toBe(1);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);

    await plugin.onDisable!(harness.api);

    expect(harness.clearCalls()).toBe(1);
    expect(harness.state.playbackListeners.size).toBe(0);
    expect(harness.state.currentItemListeners.size).toBe(0);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_DISABLED);

    const callsAfterDisable = harness.totalHostCalls();
    harness.emitPlayback({ status: 'paused', seek: 50, duration: 225 });
    harness.setCurrentItem(makeQueueItem('q2'));
    await settle();
    expect(harness.totalHostCalls()).toBe(callsAfterDisable);

    await plugin.onUnload!(harness.api);
    await settle();
    expect(harness.totalHostCalls()).toBe(callsAfterDisable);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_DISABLED);
  });

  it('cleans up an active plugin on unload without a prior disable', async () => {
    const { harness, plugin } = await startPlaying();

    await plugin.onUnload!(harness.api);

    expect(harness.clearCalls()).toBe(1);
    expect(harness.state.playbackListeners.size).toBe(0);
    expect(harness.state.currentItemListeners.size).toBe(0);
    expect(harness.state.settingListeners.get(SETTING_ENABLED)?.size ?? 0).toBe(
      0,
    );
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_DISABLED);
  });

  it('clears and unsubscribes when the setting is toggled off, then resumes', async () => {
    const { harness } = await startPlaying();

    await harness.setEnabled(false);
    await settle();
    expect(harness.clearCalls()).toBe(1);
    expect(harness.state.playbackListeners.size).toBe(0);
    expect(harness.state.currentItemListeners.size).toBe(0);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_OFF);

    harness.emitPlayback({ status: 'paused', seek: 60, duration: 225 });
    harness.setCurrentItem(makeQueueItem('q2'));
    await settle();
    expect(harness.setCalls()).toHaveLength(1);
    expect(harness.clearCalls()).toBe(1);

    harness.emitPlayback({ status: 'playing', seek: 60, duration: 225 });
    await harness.setEnabled(true);
    await settle();
    expect(harness.state.playbackSubscribeCount).toBe(2);
    expect(harness.state.queueSubscribeCount).toBe(2);
    expect(harness.setCalls().length).toBeGreaterThanOrEqual(1);
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_ACTIVE);
  });
});

describe('network isolation', () => {
  it('never touches Http or raw network APIs', async () => {
    const { harness, plugin } = await startPlaying();
    harness.advance(1_000);
    harness.emitPlayback({ status: 'paused', seek: 31, duration: 225 });
    await settle();
    await harness.setEnabled(false);
    await settle();
    await plugin.onDisable!(harness.api as NuclearPluginAPI);

    expect(harness.state.httpCalls).toBe(0);
    for (const call of harness.state.hostCalls) {
      expect(['getStatus', 'setNowPlaying', 'clear']).toContain(call.method);
    }
  });
});
