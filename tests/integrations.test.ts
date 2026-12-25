import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  buildDiscordActivity,
  createAssetResolver,
  createBridgePoller,
  DEFAULT_BRIDGE_URL,
  isSameDiscordActivity,
  normalizeBridgePresence,
  POLL_INTERVAL_MS,
  type BridgePresence,
  type DiscordActivity,
} from '../integrations/shared/sonarium-bridge.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) => readFileSync(`${root}/${relative}`, 'utf8');

const playingRaw = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  status: 'playing',
  track: {
    title: 'Blue Monday',
    artist: 'New Order',
    album: 'Power, Corruption & Lies',
    artworkUrl: 'https://example.invalid/art.jpg',
  },
  positionMs: 30_000,
  durationMs: 225_000,
  updatedAtMs: 1_800_000_030_000,
  ...overrides,
});

const createFakeScheduler = () => {
  let next: { fn: () => void; ms: number; id: number } | null = null;
  let nextId = 0;
  return {
    setTimer(fn: () => void, ms: number) {
      nextId += 1;
      next = { fn, ms, id: nextId };
      return nextId;
    },
    clearTimer(id: unknown) {
      if (next?.id === id) {
        next = null;
      }
    },
    get pending() {
      return next;
    },
  };
};

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('bridge presence normalization', () => {
  it('normalizes a playing response and clamps position to duration', () => {
    const presence = normalizeBridgePresence(
      playingRaw({ positionMs: 500_000, durationMs: 225_000 }),
    );
    expect(presence).toEqual({
      schemaVersion: 1,
      status: 'playing',
      track: {
        title: 'Blue Monday',
        artist: 'New Order',
        album: 'Power, Corruption & Lies',
        artworkUrl: 'https://example.invalid/art.jpg',
      },
      positionMs: 225_000,
      durationMs: 225_000,
      updatedAtMs: 1_800_000_030_000,
    });
  });

  it('accepts stopped with a null track and rejects malformed payloads', () => {
    expect(
      normalizeBridgePresence({
        schemaVersion: 1,
        status: 'stopped',
        track: null,
        positionMs: 0,
        durationMs: null,
        updatedAtMs: 1_800_000_000_000,
      }),
    ).toMatchObject({ status: 'stopped', track: null, positionMs: 0 });
    expect(normalizeBridgePresence(null)).toBeNull();
    expect(normalizeBridgePresence(playingRaw({ schemaVersion: 2 }))).toBeNull();
    expect(normalizeBridgePresence(playingRaw({ status: 'unknown' }))).toBeNull();
    expect(normalizeBridgePresence(playingRaw({ updatedAtMs: 0 }))).toBeNull();
    expect(normalizeBridgePresence(playingRaw({ positionMs: -1 }))).toBeNull();
    expect(normalizeBridgePresence(playingRaw({ track: null }))).toBeNull();
  });

  it('drops unsafe artwork URLs and clamps long text', () => {
    const long = 'x'.repeat(200);
    const presence = normalizeBridgePresence(
      playingRaw({
        track: {
          title: ` ${long} `,
          artist: '',
          artworkUrl: 'javascript:alert(1)',
        },
      }),
    );
    expect(presence?.track?.title).toHaveLength(128);
    expect(presence?.track?.artist).toBe('Unknown artist');
    expect(presence?.track?.artworkUrl).toBeUndefined();
    expect(presence?.track?.album).toBeUndefined();
  });
});

describe('Discord activity mapping', () => {
  const presence = normalizeBridgePresence(playingRaw()) as BridgePresence;

  it('maps playing presence with start and end timestamps in milliseconds', () => {
    const activity = buildDiscordActivity(presence, {
      applicationId: '123',
      nowMs: 1_800_000_060_000,
      assetId: 'mp:external/art',
    });
    expect(activity).toEqual({
      application_id: '123',
      name: 'Sonarium',
      type: 2,
      flags: 1,
      details: 'Blue Monday',
      state: 'New Order — Power, Corruption & Lies',
      timestamps: {
        start: 1_800_000_030_000,
        end: 1_800_000_255_000,
      },
      assets: {
        large_image: 'mp:external/art',
        large_text: 'Blue Monday — Power, Corruption & Lies',
      },
    });
  });

  it('uses startedAtMs when present and never emits a future start', () => {
    const stable = normalizeBridgePresence(
      playingRaw({ startedAtMs: 1_800_000_000_000 }),
    ) as BridgePresence;
    expect(
      buildDiscordActivity(stable, {
        applicationId: '123',
        nowMs: 1_800_000_060_000,
      })?.timestamps,
    ).toEqual({ start: 1_800_000_000_000, end: 1_800_000_225_000 });

    const future = normalizeBridgePresence(
      playingRaw({ startedAtMs: 1_900_000_000_000, durationMs: null }),
    ) as BridgePresence;
    expect(
      buildDiscordActivity(future, {
        applicationId: '123',
        nowMs: 1_800_000_060_000,
      })?.timestamps,
    ).toEqual({ start: 1_800_000_060_000 });
  });

  it('omits timestamps when paused and returns null when stopped', () => {
    const paused = normalizeBridgePresence(
      playingRaw({ status: 'paused' }),
    ) as BridgePresence;
    const activity = buildDiscordActivity(paused, {
      applicationId: '123',
      nowMs: 1_800_000_060_000,
    });
    expect(activity).toBeDefined();
    expect('timestamps' in activity!).toBe(false);
    expect(
      buildDiscordActivity(
        normalizeBridgePresence(
          playingRaw({ status: 'stopped', track: null }),
        ),
        { applicationId: '123', nowMs: 1_800_000_060_000 },
      ),
    ).toBeNull();
  });
});

describe('activity diffing', () => {
  const base = buildDiscordActivity(
    normalizeBridgePresence(playingRaw()) as BridgePresence,
    { applicationId: '123', nowMs: 1_800_000_060_000, assetId: 'mp:base' },
  ) as DiscordActivity;

  it('ignores natural playback ticks and detects seeks and metadata changes', () => {
    const naturalTick = {
      ...base,
      timestamps: { ...base.timestamps!, start: base.timestamps!.start + 500 },
    };
    expect(isSameDiscordActivity(base, naturalTick)).toBe(true);

    const seek = {
      ...base,
      timestamps: {
        start: base.timestamps!.start - 20_000,
        end: base.timestamps!.end! - 20_000,
      },
    };
    expect(isSameDiscordActivity(base, seek)).toBe(false);
    expect(isSameDiscordActivity(base, { ...base, details: 'Temptation' })).toBe(
      false,
    );
    expect(
      isSameDiscordActivity(base, {
        ...base,
        timestamps: undefined,
      }),
    ).toBe(false);
    expect(
      isSameDiscordActivity(base, {
        ...base,
        assets: { large_image: 'other', large_text: base.assets!.large_text },
      }),
    ).toBe(false);
  });
});

describe('best-effort asset resolution', () => {
  it('uses getAssetIds, falls back to fetchAssetIds, caches, and never throws', async () => {
    let fetchCalls = 0;
    const manager = {
      getAssetIds: () => [undefined],
      fetchAssetIds: async () => {
        fetchCalls += 1;
        return ['mp:resolved'];
      },
    };
    const resolve = createAssetResolver(manager);
    await expect(resolve('123', 'https://example.invalid/a')).resolves.toBe(
      'mp:resolved',
    );
    await expect(resolve('123', 'https://example.invalid/a')).resolves.toBe(
      'mp:resolved',
    );
    expect(fetchCalls).toBe(1);
    await expect(resolve('123', '')).resolves.toBeUndefined();
    await expect(createAssetResolver(undefined)('123', 'x')).resolves.toBeUndefined();
    await expect(
      createAssetResolver({
        fetchAssetIds: async () => {
          throw new Error('asset service down');
        },
      })('123', 'x'),
    ).resolves.toBeUndefined();
  });
});

describe('bridge poller', () => {
  it('polls immediately, dispatches only on changes, and clears once on stop', async () => {
    const scheduler = createFakeScheduler();
    const dispatched: Array<DiscordActivity | null> = [];
    let response: unknown = playingRaw();
    const poller = createBridgePoller({
      applicationId: '123',
      now: () => 1_800_000_060_000,
      fetchJson: async () => response,
      dispatch: (activity) => {
        dispatched.push(activity);
      },
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });

    await poller.start();
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]?.details).toBe('Blue Monday');
    expect(scheduler.pending?.ms).toBe(POLL_INTERVAL_MS);
    expect(poller.getState()).toMatchObject({ running: true, hasActivity: true });

    // Same track one second later: natural tick, no dispatch.
    response = playingRaw({ positionMs: 31_000, updatedAtMs: 1_800_000_031_000 });
    await poller.refresh();
    expect(dispatched).toHaveLength(1);

    // Large seek: new dispatch.
    response = playingRaw({ positionMs: 120_000, updatedAtMs: 1_800_000_120_000 });
    await poller.refresh();
    expect(dispatched).toHaveLength(2);

    // Pause: dispatch without timestamps.
    response = playingRaw({
      status: 'paused',
      positionMs: 120_000,
      updatedAtMs: 1_800_000_121_000,
    });
    await poller.refresh();
    expect(dispatched).toHaveLength(3);
    expect('timestamps' in (dispatched[2] as DiscordActivity)).toBe(false);

    await poller.stop();
    expect(dispatched).toHaveLength(4);
    expect(dispatched[3]).toBeNull();
    expect(scheduler.pending).toBeNull();
    expect(poller.getState()).toMatchObject({ running: false, hasActivity: false });

    // Stopping again does not dispatch another clear.
    await poller.stop();
    expect(dispatched).toHaveLength(4);
  });

  it('clears on stopped, unreachable and invalid bridge responses', async () => {
    const scheduler = createFakeScheduler();
    const dispatched: Array<DiscordActivity | null> = [];
    let response: unknown = playingRaw();
    let shouldThrow = false;
    const poller = createBridgePoller({
      applicationId: '123',
      now: () => 1_800_000_060_000,
      fetchJson: async () => {
        if (shouldThrow) {
          throw new Error('connection refused');
        }
        return response;
      },
      dispatch: (activity) => {
        dispatched.push(activity);
      },
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });

    await poller.start();
    expect(dispatched).toHaveLength(1);

    response = {
      schemaVersion: 1,
      status: 'stopped',
      track: null,
      positionMs: 0,
      durationMs: null,
      updatedAtMs: 1_800_000_060_000,
    };
    await poller.refresh();
    expect(dispatched).toHaveLength(2);
    expect(dispatched[1]).toBeNull();

    // No activity shown: stopped again does not dispatch.
    await poller.refresh();
    expect(dispatched).toHaveLength(2);

    response = playingRaw();
    shouldThrow = false;
    await poller.refresh();
    expect(dispatched).toHaveLength(3);

    shouldThrow = true;
    await poller.refresh();
    expect(dispatched).toHaveLength(4);
    expect(dispatched[3]).toBeNull();
    expect(poller.getState().lastError).toContain('connection refused');

    // A second failure after clearing logs nothing new and does not re-dispatch.
    await poller.refresh();
    expect(dispatched).toHaveLength(4);
    await poller.stop();
    expect(dispatched).toHaveLength(4);
  });

  it('resolves assets before dispatch and still dispatches when lookup fails', async () => {
    const scheduler = createFakeScheduler();
    const dispatched: Array<DiscordActivity | null> = [];
    const poller = createBridgePoller({
      applicationId: '123',
      now: () => 1_800_000_060_000,
      fetchJson: async () => playingRaw(),
      resolveAsset: async () => 'mp:resolved',
      dispatch: (activity) => {
        dispatched.push(activity);
      },
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await poller.start();
    expect((dispatched[0] as DiscordActivity).assets?.large_image).toBe(
      'mp:resolved',
    );
    await poller.stop();

    const failedDispatched: Array<DiscordActivity | null> = [];
    const failing = createBridgePoller({
      applicationId: '123',
      now: () => 1_800_000_060_000,
      fetchJson: async () => playingRaw(),
      resolveAsset: async () => {
        throw new Error('lookup failed');
      },
      dispatch: (activity) => {
        failedDispatched.push(activity);
      },
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await failing.start();
    expect(failedDispatched).toHaveLength(1);
    expect('assets' in (failedDispatched[0] as DiscordActivity)).toBe(false);
    await failing.stop();
  });

  it('catches synchronous dispatch failures without throwing from stop', async () => {
    const scheduler = createFakeScheduler();
    const poller = createBridgePoller({
      applicationId: '123',
      now: () => 1_800_000_060_000,
      fetchJson: async () => playingRaw(),
      dispatch: () => {
        throw new Error('flux rejected');
      },
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await expect(poller.start()).resolves.toBeUndefined();
    expect(poller.getState().hasActivity).toBe(false);
    await expect(poller.stop()).resolves.toBeUndefined();
    await flush();
  });

  it('uses the documented default loopback bridge URL', async () => {
    let requestedUrl = '';
    const scheduler = createFakeScheduler();
    const poller = createBridgePoller({
      applicationId: '123',
      fetchJson: async (url) => {
        requestedUrl = url;
        return {
          schemaVersion: 1,
          status: 'stopped',
          track: null,
          positionMs: 0,
          durationMs: null,
          updatedAtMs: 1_800_000_000_000,
        };
      },
      dispatch: () => undefined,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await poller.start();
    expect(requestedUrl).toBe(`${DEFAULT_BRIDGE_URL}/api/v1/presence`);
    expect(DEFAULT_BRIDGE_URL).toBe('http://127.0.0.1:38471');
    await poller.stop();
  });
});

describe('companion scaffold static checks', () => {
  const walk = (relative: string): string[] => {
    const entries = readdirSync(`${root}/${relative}`, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const path = `${relative}/${entry.name}`;
      return entry.isDirectory() ? walk(path) : [path];
    });
  };

  it('keeps credential, eval and debugger escape hatches out of integration source', () => {
    const sourceFiles = walk('integrations').filter((path) =>
      /\.(?:js|ts|tsx)$/.test(path),
    );
    expect(sourceFiles).toContain('integrations/shared/sonarium-bridge.js');
    expect(sourceFiles).toContain('integrations/unbound/src/lib/presence.ts');
    expect(sourceFiles).toContain('integrations/valenced/js/index.js');
    expect(sourceFiles).toContain(
      'integrations/raincord/src/plugins/richpresence-bridge/index.ts',
    );
    const forbidden = [
      [/account-token/i, 'account-token'],
      [/\bWebSocket\b/, 'WebSocket'],
      [/\beval\s*\(/, 'eval'],
      [/new\s+Function\s*\(/, 'new Function'],
      [/\/api\/v1\/openapi\.json/, 'Unbound catalog API'],
      [/console-token/i, 'console token'],
    ] as const;
    for (const file of sourceFiles) {
      const source = read(file);
      for (const [pattern, label] of forbidden) {
        expect(pattern.test(source), `${file} uses ${label}`).toBe(false);
      }
    }
  });

  it('manifests restrict companions to loopback and avoid account-token permission', () => {
    const unbound = JSON.parse(read('integrations/unbound/manifest.json'));
    expect(unbound.main).toBe('index.tsx');
    expect(unbound.network).toEqual(['127.0.0.1']);
    expect(unbound.permissions).toBeUndefined();
    expect(JSON.stringify(unbound)).not.toContain('account-token');
    expect(unbound.platforms).toBeUndefined();
    expect(unbound.capabilities).toBeUndefined();

    const valenced = JSON.parse(read('integrations/valenced/manifest.json'));
    expect(valenced.format).toBe(1);
    expect(valenced.id).toBe('sonarium.rich-presence');
    expect(valenced.dist.script).toBe('index.js');
    expect(valenced.dependencies['valenced.api']).toBeDefined();
    expect(valenced.dependencies.discord.version).toContain('358.15');
    expect(JSON.stringify(valenced)).not.toContain('account-token');
  });

  it('documents every requested client and the companion bridge contract', () => {
    const compatibility = read('COMPATIBILITY.md');
    for (const client of [
      'Aliucord',
      'Raincord',
      'Valenced',
      'Unbound',
      'Official Discord',
    ]) {
      expect(compatibility).toContain(client);
    }
    expect(compatibility).toContain('MPL-2.0');
    expect(compatibility).toContain('BSD-3-Clause');
    expect(compatibility).toContain('OSL-3.0');
    expect(compatibility).toContain('GPL-3.0');
    expect(compatibility).toContain('Terms of Service');
    const bridge = read('integrations/LOCAL_BRIDGE.md');
    expect(bridge).toContain('GET /api/v1/presence');
    expect(bridge).toContain('127.0.0.1');
    expect(bridge).toContain('status');
    expect(bridge).toContain('positionMs');
    expect(bridge).toContain('durationMs');
    expect(read('README.md')).toContain('COMPATIBILITY.md');
    expect(read('HOST_CONTRACT.md')).toContain('COMPATIBILITY.md');
  });
});
