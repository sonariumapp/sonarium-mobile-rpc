import { describe, expect, it } from 'vitest';

import type { DiscordPresenceSnapshot } from '../src/activity';
import {
  createMobileRpcPlugin,
  FLUXER_STATUS_OFF,
  SETTING_FLUXER_ENABLED,
  SETTING_FLUXER_STATUS,
  SETTING_FLUXER_TOKEN,
  SETTING_STOAT_ENABLED,
  SETTING_STOAT_STATUS,
  SETTING_STOAT_TOKEN,
  STATUS_DISABLED,
  STOAT_STATUS_OFF,
} from '../src/index';
import {
  createFluxerProvider,
  createStoatProvider,
  formatCustomStatusText,
  MAX_CUSTOM_STATUS_LENGTH,
  type HttpFetch,
  type HttpResponseLike,
} from '../src/providers';
import {
  createHarness,
  makeQueueItem,
  settle,
  type FakeHttpRequest,
  type FakeHttpResult,
} from './helpers';

const PLAYING: DiscordPresenceSnapshot = {
  title: 'Blue Monday',
  artist: 'New Order',
  album: 'Power, Corruption & Lies',
  isPlaying: true,
  positionSeconds: 30,
  durationSeconds: 225,
  startedAt: 1_800_000_000,
};

const PAUSED: DiscordPresenceSnapshot = {
  ...PLAYING,
  isPlaying: false,
  positionSeconds: 121,
  durationSeconds: 225,
  startedAt: undefined,
};

const FLUXER_TOKEN = 'flx_secret_session_token';
const STOAT_TOKEN = 'stoat_secret_session_token';
const FLUXER_ORIGINAL = {
  text: 'old fluxer status',
  emoji_id: '1234567890',
  emoji_name: null,
  expires_at: '2026-12-31T23:59:59.000Z',
};

const jsonResponse = (
  status: number,
  body?: unknown,
  text?: string,
): HttpResponseLike => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => text ?? (body === undefined ? '' : JSON.stringify(body)),
});

const createScheduler = () => {
  let next: { fn: () => void; ms: number; id: number } | null = null;
  let nextId = 0;
  return {
    setTimer(fn: () => void, ms: number) {
      nextId += 1;
      next = { fn, ms, id: nextId };
      return nextId;
    },
    clearTimer(handle: unknown) {
      if (next?.id === handle) {
        next = null;
      }
    },
    tick() {
      const current = next;
      next = null;
      if (current) {
        current.fn();
      }
      return current?.ms ?? null;
    },
    get pending() {
      return next;
    },
  };
};

const normalizeResponse = (
  result: FakeHttpResult | HttpResponseLike,
): HttpResponseLike => {
  if (typeof (result as HttpResponseLike).json === 'function') {
    return result as HttpResponseLike;
  }
  const fake = result as FakeHttpResult;
  return jsonResponse(fake.status ?? 200, fake.body);
};

const makeRecordingHttp = (
  responder: (
    request: FakeHttpRequest,
  ) => Promise<FakeHttpResult | HttpResponseLike> | FakeHttpResult | HttpResponseLike,
) => {
  const requests: FakeHttpRequest[] = [];
  const http: HttpFetch = async (url, init) => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(init?.headers ?? {})) {
      headers[key] = String(value);
    }
    const request: FakeHttpRequest = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers,
      body: init?.body,
    };
    requests.push(request);
    return normalizeResponse(await responder(request));
  };
  return { http, requests };
};

const fluxerResponder = (request: FakeHttpRequest): FakeHttpResult => {
  if (request.url === 'https://fluxer.com/.well-known/fluxer') {
    return {
      status: 200,
      body: { endpoints: { api_public: 'https://fluxer.example/api/' } },
    };
  }
  if (
    request.url === 'https://fluxer.example/api/v1/users/@me/settings' &&
    request.method === 'GET'
  ) {
    return {
      status: 200,
      body: { custom_status: FLUXER_ORIGINAL, status: 'online' },
    };
  }
  if (
    request.url === 'https://fluxer.example/api/v1/users/@me/settings' &&
    request.method === 'PATCH'
  ) {
    return { status: 200, body: {} };
  }
  throw new Error(`unexpected request ${request.method} ${request.url}`);
};

const stoatResponder = (request: FakeHttpRequest): FakeHttpResult => {
  if (
    request.url === 'https://api.stoat.chat/users/@me' &&
    request.method === 'GET'
  ) {
    return {
      status: 200,
      body: {
        _id: 'user',
        status: { text: 'old stoat status', presence: 'online' },
      },
    };
  }
  if (
    request.url === 'https://api.stoat.chat/users/@me' &&
    request.method === 'PATCH'
  ) {
    return { status: 204 };
  }
  throw new Error(`unexpected request ${request.method} ${request.url}`);
};

const patchBodies = (requests: FakeHttpRequest[]) =>
  requests
    .filter((request) => request.method === 'PATCH')
    .map((request) => JSON.parse(request.body ?? '{}') as unknown);

describe('custom status formatting', () => {
  it('formats playing/paused text and truncates Unicode-safely to 128 chars', () => {
    expect(formatCustomStatusText(PLAYING)).toBe('🎧 Blue Monday — New Order');
    expect(formatCustomStatusText(PAUSED)).toBe('⏸ Blue Monday — New Order');
    expect(formatCustomStatusText(null)).toBeNull();
    const long = formatCustomStatusText({
      ...PLAYING,
      title: '🎵'.repeat(100),
      artist: 'A'.repeat(100),
    });
    expect(long).not.toBeNull();
    expect(Array.from(long!)).toHaveLength(MAX_CUSTOM_STATUS_LENGTH);
    expect(long!.startsWith('🎧 ')).toBe(true);
    expect(long!.includes('🎵')).toBe(true);
  });
});

describe('Fluxer custom status provider', () => {
  it('discovers the API, updates custom_status without status, and restores exactly', async () => {
    const scheduler = createScheduler();
    const statuses: string[] = [];
    const logs: string[] = [];
    let nowMs = 1_000;
    const { http, requests } = makeRecordingHttp(fluxerResponder);
    const provider = createFluxerProvider({
      http,
      now: () => nowMs,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
      onStatus: (status) => statuses.push(status),
      logger: { warn: (message) => logs.push(message) },
    });

    await provider.start(FLUXER_TOKEN);
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: 'https://fluxer.com/.well-known/fluxer',
    });
    expect(requests[1]).toMatchObject({
      method: 'GET',
      url: 'https://fluxer.example/api/v1/users/@me/settings',
    });
    expect(requests[1].headers.Authorization).toBe(FLUXER_TOKEN);
    expect(provider.getStatusText()).toBe('Ready — waiting for playback.');

    provider.setPresence(PLAYING);
    await settle();
    expect(patchBodies(requests)).toEqual([
      { custom_status: { text: '🎧 Blue Monday — New Order' } },
    ]);
    expect(provider.getStatusText()).toBe(
      'Active — sharing custom status on Fluxer.',
    );
    const playingPatch = requests.find((request) => request.method === 'PATCH');
    expect(playingPatch?.headers.Authorization).toBe(FLUXER_TOKEN);
    expect(JSON.parse(playingPatch?.body ?? '{}')).not.toHaveProperty(
      'status',
    );

    provider.setPresence(PAUSED);
    await settle();
    expect(patchBodies(requests)).toEqual([
      { custom_status: { text: '🎧 Blue Monday — New Order' } },
      { custom_status: { text: '⏸ Blue Monday — New Order' } },
    ]);

    // Playback stops: restore the exact original custom_status (emoji + expiry).
    provider.setPresence(null);
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: FLUXER_ORIGINAL,
    });
    expect(provider.getStatusText()).toBe('Ready — waiting for playback.');

    // Apply again, then stop the provider: must restore once more.
    provider.setPresence(PLAYING);
    await settle();
    await provider.stop();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: FLUXER_ORIGINAL,
    });
    expect(provider.getStatusText()).toBe(FLUXER_STATUS_OFF);

    expect(JSON.stringify(statuses)).not.toContain(FLUXER_TOKEN);
    expect(JSON.stringify(logs)).not.toContain(FLUXER_TOKEN);
    expect(requests.filter((request) => request.method === 'GET')).toHaveLength(
      2,
    );
    expect(requests.every((request) => !request.url.includes(FLUXER_TOKEN))).toBe(
      true,
    );
  });

  it('falls back to the public API base when discovery fails or is incomplete', async () => {
    const { http, requests } = makeRecordingHttp((request) => {
      if (request.url === 'https://fluxer.com/.well-known/fluxer') {
        return jsonResponse(503, {});
      }
      if (
        request.url === 'https://fluxer.com/api/v1/users/@me/settings' &&
        request.method === 'GET'
      ) {
        return jsonResponse(200, { custom_status: null });
      }
      if (
        request.url === 'https://fluxer.com/api/v1/users/@me/settings' &&
        request.method === 'PATCH'
      ) {
        return jsonResponse(200, {});
      }
      throw new Error(`unexpected ${request.method} ${request.url}`);
    });
    const provider = createFluxerProvider({ http });
    await provider.start(FLUXER_TOKEN);
    provider.setPresence(PLAYING);
    await settle();
    await provider.stop();
    expect(requests[1].url).toBe(
      'https://fluxer.com/api/v1/users/@me/settings',
    );
    // Original custom_status was null, so restore sends null.
    expect(patchBodies(requests).at(-1)).toEqual({ custom_status: null });
  });

  it('reports 401 safely and never leaks tokens, and rejects non-flx_ tokens', async () => {
    const statuses: string[] = [];
    const logs: string[] = [];
    const { http, requests } = makeRecordingHttp((request) => {
      if (request.url === 'https://fluxer.com/.well-known/fluxer') {
        return jsonResponse(200, {
          endpoints: { api_public: 'https://fluxer.example/api' },
        });
      }
      return jsonResponse(401, { message: `bad ${FLUXER_TOKEN}` });
    });
    const provider = createFluxerProvider({
      http,
      onStatus: (status) => statuses.push(status),
      logger: { warn: (message) => logs.push(message) },
    });
    await provider.start(FLUXER_TOKEN);
    expect(provider.getStatusText()).toBe(
      'Error — Fluxer rejected the session token (HTTP 401).',
    );
    expect(provider.getStatusText()).not.toContain(FLUXER_TOKEN);
    expect(JSON.stringify(statuses)).not.toContain(FLUXER_TOKEN);
    expect(JSON.stringify(logs)).not.toContain(FLUXER_TOKEN);

    const invalid = createFluxerProvider({ http });
    const countBefore = requests.length;
    await invalid.start('Bot not_a_user_session_token');
    expect(requests.length).toBe(countBefore);
    expect(invalid.getStatusText()).toBe(
      'Error — Fluxer user session token must start with flx_.',
    );
    expect(invalid.getStatusText()).not.toContain('not_a_user_session_token');
  });
});

describe('Stoat custom status provider', () => {
  it('uses X-Session-Token, omits presence, throttles/coalesces PATCH and restores', async () => {
    const scheduler = createScheduler();
    const statuses: string[] = [];
    let nowMs = 10_000;
    const { http, requests } = makeRecordingHttp(stoatResponder);
    const provider = createStoatProvider({
      http,
      now: () => nowMs,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
      onStatus: (status) => statuses.push(status),
    });

    await provider.start(STOAT_TOKEN);
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.stoat.chat/users/@me',
    });
    expect(requests[0].headers['X-Session-Token']).toBe(STOAT_TOKEN);
    expect(provider.getStatusText()).toBe('Ready — waiting for playback.');

    provider.setPresence(PLAYING);
    await settle();
    expect(patchBodies(requests)).toEqual([
      { status: { text: '🎧 Blue Monday — New Order' } },
    ]);
    expect(patchBodies(requests)[0]).not.toHaveProperty('presence');
    const firstPatch = requests.find((request) => request.method === 'PATCH');
    expect(firstPatch?.headers['X-Session-Token']).toBe(STOAT_TOKEN);

    // Updates inside the 5s window are coalesced to the latest snapshot.
    nowMs += 1_000;
    provider.setPresence(PAUSED);
    await settle();
    provider.setPresence({
      ...PLAYING,
      title: 'Temptation',
      artist: 'New Order',
    });
    await settle();
    expect(patchBodies(requests)).toHaveLength(1);
    expect(scheduler.pending?.ms).toBe(4_000);

    nowMs += 4_000;
    scheduler.tick();
    await settle();
    expect(patchBodies(requests)).toEqual([
      { status: { text: '🎧 Blue Monday — New Order' } },
      { status: { text: '🎧 Temptation — New Order' } },
    ]);

    // Next update before another 5s is delayed, not dropped.
    nowMs += 2_000;
    provider.setPresence(PAUSED);
    await settle();
    expect(patchBodies(requests)).toHaveLength(2);
    expect(scheduler.pending?.ms).toBe(3_000);
    nowMs += 3_000;
    scheduler.tick();
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      status: { text: '⏸ Blue Monday — New Order' },
    });

    await provider.stop();
    expect(patchBodies(requests).at(-1)).toEqual({
      status: { text: 'old stoat status' },
    });
    expect(provider.getStatusText()).toBe(STOAT_STATUS_OFF);
    expect(JSON.stringify(statuses)).not.toContain(STOAT_TOKEN);
    expect(requests.every((request) => !request.url.includes(STOAT_TOKEN))).toBe(
      true,
    );
  });

  it('clears StatusText when there was no previous status text', async () => {
    const { http, requests } = makeRecordingHttp((request) => {
      if (request.method === 'GET') {
        return jsonResponse(200, { _id: 'user', status: {} });
      }
      return jsonResponse(204);
    });
    const provider = createStoatProvider({ http });
    await provider.start(STOAT_TOKEN);
    provider.setPresence(PLAYING);
    await settle();
    await provider.stop();
    expect(patchBodies(requests)).toEqual([
      { status: { text: '🎧 Blue Monday — New Order' } },
      { remove: ['StatusText'] },
    ]);
  });

  it('reports 401 safely and never leaks tokens or response bodies', async () => {
    const logs: string[] = [];
    const statuses: string[] = [];
    const { http } = makeRecordingHttp(() =>
      jsonResponse(401, { message: `invalid ${STOAT_TOKEN}` }),
    );
    const provider = createStoatProvider({
      http,
      onStatus: (status) => statuses.push(status),
      logger: { warn: (message) => logs.push(message) },
    });
    await provider.start(STOAT_TOKEN);
    expect(provider.getStatusText()).toBe(
      'Error — Stoat rejected the session token (HTTP 401).',
    );
    expect(provider.getStatusText()).not.toContain(STOAT_TOKEN);
    expect(JSON.stringify(statuses)).not.toContain(STOAT_TOKEN);
    expect(JSON.stringify(logs)).not.toContain(STOAT_TOKEN);
  });
});

describe('plugin provider integration', () => {
  it('runs Fluxer custom status independently of Discord, updates playback, disables and cleans up', async () => {
    const scheduler = createScheduler();
    const requests: FakeHttpRequest[] = [];
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: { status: 'playing', seek: 30, duration: 225 },
      httpResponder: (request) => {
        requests.push(request);
        return fluxerResponder(request);
      },
    });
    const plugin = createMobileRpcPlugin({
      now: () => harness.state.nowMs,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await plugin.onEnable!(harness.api);
    await harness.api.Settings.set(SETTING_FLUXER_TOKEN, FLUXER_TOKEN);
    await harness.api.Settings.set(SETTING_FLUXER_ENABLED, true);
    await settle();
    await settle();

    expect(harness.setCalls()).toHaveLength(0);
    expect(harness.state.playbackSubscribeCount).toBe(1);
    expect(patchBodies(requests)).toEqual([
      { custom_status: { text: '🎧 Blue Monday — New Order' } },
    ]);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toBe(
      'Active — sharing custom status on Fluxer.',
    );

    harness.advance(1_000);
    harness.emitPlayback({ status: 'paused', seek: 31, duration: 225 });
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: { text: '⏸ Blue Monday — New Order' },
    });

    // Disabling the provider restores the original status and drops watchers
    // when Discord Rich Presence is also off.
    await harness.api.Settings.set(SETTING_FLUXER_ENABLED, false);
    await settle();
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: FLUXER_ORIGINAL,
    });
    expect(harness.state.playbackListeners.size).toBe(0);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toBe(FLUXER_STATUS_OFF);

    // Re-enable, then disable the whole plugin: must restore and mark disabled.
    await harness.api.Settings.set(SETTING_FLUXER_ENABLED, true);
    await settle();
    await settle();
    await plugin.onDisable!(harness.api);
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: FLUXER_ORIGINAL,
    });
    expect(harness.state.playbackListeners.size).toBe(0);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toBe(STATUS_DISABLED);
    expect(JSON.stringify(harness.state.logs)).not.toContain(FLUXER_TOKEN);
    expect(String(harness.setting(SETTING_FLUXER_STATUS))).not.toContain(
      FLUXER_TOKEN,
    );
  });

  it('runs Stoat custom status with throttled coalescing and cleanup restore', async () => {
    const scheduler = createScheduler();
    const requests: FakeHttpRequest[] = [];
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: { status: 'playing', seek: 30, duration: 225 },
      httpResponder: (request) => {
        requests.push(request);
        return stoatResponder(request);
      },
    });
    const plugin = createMobileRpcPlugin({
      now: () => harness.state.nowMs,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await plugin.onEnable!(harness.api);
    await harness.api.Settings.set(SETTING_STOAT_TOKEN, STOAT_TOKEN);
    await harness.api.Settings.set(SETTING_STOAT_ENABLED, true);
    await settle();
    await settle();
    expect(patchBodies(requests)).toEqual([
      { status: { text: '🎧 Blue Monday — New Order' } },
    ]);

    harness.advance(1_000);
    harness.emitPlayback({ status: 'paused', seek: 31, duration: 225 });
    await settle();
    expect(patchBodies(requests)).toHaveLength(1);
    expect(scheduler.pending?.ms).toBe(4_000);
    harness.advance(4_000);
    scheduler.tick();
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      status: { text: '⏸ Blue Monday — New Order' },
    });

    await plugin.onUnload!(harness.api);
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      status: { text: 'old stoat status' },
    });
    expect(harness.setting(SETTING_STOAT_STATUS)).toBe(STATUS_DISABLED);
    expect(JSON.stringify(harness.state.logs)).not.toContain(STOAT_TOKEN);
  });

  it('keeps Fluxer/Stoat custom status working when the Discord host capability is missing', async () => {
    const scheduler = createScheduler();
    const requests: FakeHttpRequest[] = [];
    const harness = createHarness({
      host: 'missing',
      currentItem: makeQueueItem('q1'),
      playback: { status: 'playing', seek: 30, duration: 225 },
      httpResponder: (request) => {
        requests.push(request);
        return fluxerResponder(request);
      },
    });
    const plugin = createMobileRpcPlugin({
      now: () => harness.state.nowMs,
      setTimer: scheduler.setTimer,
      clearTimer: scheduler.clearTimer,
    });
    await plugin.onEnable!(harness.api);
    await harness.api.Settings.set(SETTING_FLUXER_TOKEN, FLUXER_TOKEN);
    await harness.api.Settings.set(SETTING_FLUXER_ENABLED, true);
    await settle();
    await settle();
    expect(harness.setCalls()).toHaveLength(0);
    expect(patchBodies(requests)).toEqual([
      { custom_status: { text: '🎧 Blue Monday — New Order' } },
    ]);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toBe(
      'Active — sharing custom status on Fluxer.',
    );
    await plugin.onDisable!(harness.api);
    await settle();
    expect(patchBodies(requests).at(-1)).toEqual({
      custom_status: FLUXER_ORIGINAL,
    });
  });

  it('does not make network calls for disabled providers or missing tokens', async () => {
    const harness = createHarness({
      currentItem: makeQueueItem('q1'),
      playback: { status: 'playing', seek: 30, duration: 225 },
    });
    const plugin = createMobileRpcPlugin({
      now: () => harness.state.nowMs,
    });
    await plugin.onEnable!(harness.api);
    await harness.api.Settings.set(SETTING_FLUXER_ENABLED, true);
    await harness.api.Settings.set(SETTING_STOAT_ENABLED, true);
    await settle();
    await settle();
    expect(harness.state.httpCalls).toBe(0);
    expect(harness.setting(SETTING_FLUXER_STATUS)).toContain('Error');
    expect(harness.setting(SETTING_STOAT_STATUS)).toContain('Error');
  });
});
