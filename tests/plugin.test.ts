import { describe, expect, it } from 'vitest';

import type { NuclearPluginAPI, PlaybackState } from '@nuclearplayer/plugin-sdk';

import { HOST_UNSUPPORTED_MESSAGE } from '../src/discord';
import {
  createMobileRpcPlugin,
  RETRY_INTERVAL_MS,
  SETTING_ENABLED,
  SETTING_ENDPOINT,
  SETTING_STATUS,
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
    ]);
    const enabled = harness.state.definitions.find(
      (definition) => definition.id === SETTING_ENABLED,
    );
    expect(enabled).toMatchObject({
      kind: 'boolean',
      default: false,
      widget: { type: 'toggle' },
    });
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
      isPlaying: false,
      positionSeconds: 121,
      durationSeconds: 225,
    });
    expect(harness.setting(SETTING_STATUS)).toBe(STATUS_PAUSED);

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
