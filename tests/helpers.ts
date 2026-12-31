import type {
  NuclearPluginAPI,
  PlaybackState,
  QueueItem,
  SettingDefinition,
  SettingValue,
} from '@nuclearplayer/plugin-sdk';

import type { DiscordPresenceSnapshot } from '../src/activity';
import type { DiscordPresenceHostStatus } from '../src/discord';

export type HostCall =
  | { method: 'getStatus' }
  | { method: 'setNowPlaying'; snapshot: DiscordPresenceSnapshot }
  | { method: 'clear' };

export type FakeHttpRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
};

export type FakeHttpResult = {
  status?: number;
  body?: unknown;
};

export type FakeHttpResponder = (
  request: FakeHttpRequest,
) => FakeHttpResult | Promise<FakeHttpResult>;

export type FakeState = {
  nowMs: number;
  definitions: SettingDefinition[];
  values: Map<string, SettingValue>;
  settingListeners: Map<string, Set<(value: SettingValue) => void>>;
  settingsSetCalls: Array<{ id: string; value: SettingValue }>;
  playback: PlaybackState;
  playbackListeners: Set<(state: PlaybackState) => void>;
  currentItem: QueueItem | undefined;
  currentItemListeners: Set<(item: QueueItem | undefined) => void>;
  playbackSubscribeCount: number;
  queueSubscribeCount: number;
  hostStatus: DiscordPresenceHostStatus;
  hostCalls: HostCall[];
  failSet: Error | null;
  failClear: Error | null;
  failStatus: Error | null;
  historySummary: string;
  failHistory: Error | null;
  historyCalls: Array<{ period: string; limit?: number }>;
  httpCalls: number;
  httpRequests: FakeHttpRequest[];
  httpResponder: FakeHttpResponder | null;
  logs: Array<{ level: string; message: string }>;
};

export type FakeOptions = {
  host?: 'default' | 'missing' | 'unavailable';
  nowMs?: number;
  currentItem?: QueueItem;
  playback?: PlaybackState;
  status?: Partial<DiscordPresenceHostStatus>;
  historySummary?: string;
  failHistory?: Error;
  historyMissing?: boolean;
  httpResponder?: FakeHttpResponder;
};

export type Harness = {
  api: NuclearPluginAPI;
  state: FakeState;
  setEnabled: (enabled: boolean) => Promise<void>;
  setCurrentItem: (item: QueueItem | undefined) => void;
  emitPlayback: (state: PlaybackState) => void;
  advance: (ms: number) => void;
  setting: (id: string) => SettingValue | undefined;
  setCalls: () => DiscordPresenceSnapshot[];
  clearCalls: () => number;
  statusCalls: () => number;
  totalHostCalls: () => number;
};

const jsonClone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const makeTrack = (overrides: Record<string, unknown> = {}) => ({
  title: 'Blue Monday',
  artists: [{ name: 'New Order', roles: [] }],
  album: {
    title: 'Power, Corruption & Lies',
    artists: [],
    source: { provider: 'test', id: 'album-1' },
  },
  durationMs: 225_000,
  source: { provider: 'test', id: 'track-1' },
  ...overrides,
});

export const makeQueueItem = (
  id: string,
  track: Record<string, unknown> = makeTrack(),
): QueueItem =>
  ({
    id,
    track: track as unknown as QueueItem['track'],
    status: 'success',
    addedAtIso: '2026-01-01T00:00:00.000Z',
  }) as QueueItem;

export const createHarness = (options: FakeOptions = {}): Harness => {
  const hostMode = options.host ?? 'default';
  const state: FakeState = {
    nowMs: options.nowMs ?? 1_700_000_000_000,
    definitions: [],
    values: new Map(),
    settingListeners: new Map(),
    settingsSetCalls: [],
    playback: options.playback ?? {
      status: 'stopped',
      seek: 0,
      duration: 0,
    },
    playbackListeners: new Set(),
    currentItem: options.currentItem,
    currentItemListeners: new Set(),
    playbackSubscribeCount: 0,
    queueSubscribeCount: 0,
    hostStatus: {
      available: hostMode !== 'unavailable',
      connected: true,
      installed: true,
      signedIn: true,
      enabled: true,
      applicationId: '1038970224050962582',
      endpoint: 'discord-social-sdk/1.10 (android)',
      ownerPluginId: null,
      ...(hostMode === 'unavailable'
        ? { reason: 'native Discord bridge is not compiled into this build' }
        : {}),
      ...options.status,
    },
    hostCalls: [],
    failSet: null,
    failClear: null,
    failStatus: null,
    historySummary: options.historySummary ?? 'All time: 1,250 plays',
    failHistory: options.failHistory ?? null,
    historyCalls: [],
    httpCalls: 0,
    httpRequests: [],
    httpResponder: options.httpResponder ?? null,
    logs: [],
  };

  const settingDefault = (id: string): SettingValue | undefined =>
    state.definitions.find((definition) => definition.id === id)?.default;

  const settings = {
    register: async (definitions: SettingDefinition[]) => {
      state.definitions.push(...definitions);
      for (const definition of definitions) {
        if (
          definition.default !== undefined &&
          !state.values.has(definition.id)
        ) {
          state.values.set(definition.id, definition.default);
        }
      }
      return { registered: definitions.map((definition) => definition.id) };
    },
    get: async (id: string) =>
      state.values.has(id) ? state.values.get(id) : settingDefault(id),
    set: async (id: string, value: SettingValue) => {
      const previous = state.values.has(id)
        ? state.values.get(id)
        : settingDefault(id);
      state.values.set(id, value);
      state.settingsSetCalls.push({ id, value });
      if (previous !== value) {
        for (const listener of [...(state.settingListeners.get(id) ?? [])]) {
          listener(value);
        }
      }
    },
    subscribe: (id: string, listener: (value: SettingValue) => void) => {
      let listeners = state.settingListeners.get(id);
      if (!listeners) {
        listeners = new Set();
        state.settingListeners.set(id, listeners);
      }
      listeners.add(listener);
      return () => {
        state.settingListeners.get(id)?.delete(listener);
      };
    },
  };

  const playback = {
    getState: async () => ({ ...state.playback }),
    subscribe: (listener: (value: PlaybackState) => void) => {
      state.playbackSubscribeCount += 1;
      state.playbackListeners.add(listener);
      return () => {
        state.playbackListeners.delete(listener);
      };
    },
  };

  const queue = {
    getCurrentItem: async () => state.currentItem,
    subscribeToCurrentItem: (
      listener: (item: QueueItem | undefined) => void,
    ) => {
      state.queueSubscribeCount += 1;
      state.currentItemListeners.add(listener);
      return () => {
        state.currentItemListeners.delete(listener);
      };
    },
  };

  const logger = {
    trace: (message: unknown) => pushLog('trace', message),
    debug: (message: unknown) => pushLog('debug', message),
    info: (message: unknown) => pushLog('info', message),
    warn: (message: unknown) => pushLog('warn', message),
    error: (message: unknown) => pushLog('error', message),
    log: (level: unknown, message: unknown) =>
      pushLog(String(level), message),
  };

  function pushLog(level: string, message: unknown): void {
    state.logs.push({ level, message: String(message) });
  }

  const discordPresence =
    hostMode === 'missing'
      ? undefined
      : {
          getStatus: async () => {
            state.hostCalls.push({ method: 'getStatus' });
            if (state.failStatus) {
              throw state.failStatus;
            }
            return { ...state.hostStatus };
          },
          setNowPlaying: async (snapshot: DiscordPresenceSnapshot) => {
            state.hostCalls.push({
              method: 'setNowPlaying',
              snapshot: jsonClone(snapshot),
            });
            if (state.failSet) {
              throw state.failSet;
            }
          },
          clear: async () => {
            state.hostCalls.push({ method: 'clear' });
            if (state.failClear) {
              throw state.failClear;
            }
          },
        };

  const history = {
    getSummary: async (period: string, limit?: number) => {
      state.historyCalls.push({ period, limit });
      if (state.failHistory) {
        throw state.failHistory;
      }
      return state.historySummary;
    },
  };

  const api = {
    Settings: settings,
    Playback: playback,
    Queue: queue,
    Logger: logger,
    Http: {
      fetch: async (
        input: string | URL,
        init?: {
          method?: string;
          headers?: Record<string, string>;
          body?: string;
        },
      ) => {
        state.httpCalls += 1;
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(init?.headers ?? {})) {
          headers[key] = String(value);
        }
        const body = typeof init?.body === 'string' ? init.body : undefined;
        const request: FakeHttpRequest = { url, method, headers, body };
        state.httpRequests.push(request);
        if (!state.httpResponder) {
          throw new Error('network is not available to worker plugins');
        }
        const result = await state.httpResponder(request);
        const status = result.status ?? 200;
        const text =
          result.body === undefined
            ? ''
            : typeof result.body === 'string'
              ? result.body
              : JSON.stringify(result.body);
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => JSON.parse(text),
          text: async () => text,
        };
      },
    },
    ...(options.historyMissing ? {} : { History: history }),
    ...(discordPresence ? { DiscordPresence: discordPresence } : {}),
  } as unknown as NuclearPluginAPI;

  return {
    api,
    state,
    setEnabled: async (enabled: boolean) => {
      await settings.set('enabled', enabled);
    },
    setCurrentItem: (item) => {
      state.currentItem = item;
      for (const listener of [...state.currentItemListeners]) {
        listener(item);
      }
    },
    emitPlayback: (next) => {
      state.playback = { ...next };
      for (const listener of [...state.playbackListeners]) {
        listener({ ...next });
      }
    },
    advance: (ms) => {
      state.nowMs += ms;
    },
    setting: (id) =>
      state.values.has(id) ? state.values.get(id) : settingDefault(id),
    setCalls: () =>
      state.hostCalls.flatMap((call) =>
        call.method === 'setNowPlaying' ? [call.snapshot] : [],
      ),
    clearCalls: () =>
      state.hostCalls.filter((call) => call.method === 'clear').length,
    statusCalls: () =>
      state.hostCalls.filter((call) => call.method === 'getStatus').length,
    totalHostCalls: () => state.hostCalls.length,
  };
};

export const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};
