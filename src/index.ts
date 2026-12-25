import type {
  NuclearPlugin,
  NuclearPluginAPI,
  PlaybackState,
  SettingDefinition,
  SettingValue,
} from '@nuclearplayer/plugin-sdk';

import {
  buildNowPlayingSnapshot,
  formatListeningSummary,
  isSamePresence,
  SEEK_TOLERANCE_SECONDS,
  type DiscordPresenceListeningStats,
  type DiscordPresenceSnapshot,
} from './activity';
import {
  describeDiscordEndpoint,
  getDiscordPresenceHost,
  isDiscordPresenceOwnershipError,
  parseDiscordPresenceStatus,
  PLUGIN_ID,
  unavailableStatusText,
  type DiscordPresenceHost,
  type DiscordPresenceHostStatus,
} from './discord';

export const SETTING_ENABLED = 'enabled';
export const SETTING_STATUS = 'status';
export const SETTING_ENDPOINT = 'endpoint';
export const SETTING_SHARE_STATS = 'shareStats';
export const SETTING_BUTTON_LABEL = 'buttonLabel';
export const SETTING_BUTTON_URL = 'buttonUrl';
export const SETTING_BUTTON2_LABEL = 'button2Label';
export const SETTING_BUTTON2_URL = 'button2Url';

export const DEFAULT_BUTTON_LABEL = 'Get Sonarium';
export const DEFAULT_BUTTON_URL = 'https://sonariumapp.github.io/';

export const STATUS_OFF =
  'Off — enable above to share listening activity on Discord.';
export const STATUS_DISABLED = 'Off — plugin is disabled.';
export const STATUS_WAITING = 'Ready — waiting for playback.';
export const STATUS_ACTIVE = 'Active — sharing playback on Discord.';
export const STATUS_PAUSED =
  'Paused — showing a fixed elapsed/remaining time.';
export const STATUS_ERROR_PREFIX = 'Error — ';
export const RETRY_INTERVAL_MS = 15_000;

export const SETTINGS: SettingDefinition[] = [
  {
    id: SETTING_ENABLED,
    title: 'Share listening activity on Discord',
    description:
      'Shows the track playing in Sonarium as Discord Rich Presence. Off by default; requires a Sonarium build with Discord RPC support (desktop or Android).',
    category: 'plugins',
    kind: 'boolean',
    default: false,
    widget: { type: 'toggle' },
  },
  {
    id: SETTING_STATUS,
    title: 'Discord Rich Presence status',
    description:
      'Read-only. What the plugin last told the host and whether Discord accepted it.',
    category: 'plugins',
    kind: 'string',
    default: STATUS_OFF,
    widget: { type: 'info' },
  },
  {
    id: SETTING_ENDPOINT,
    title: 'Discord Rich Presence endpoint',
    description:
      'Read-only. Host-reported Discord bridge endpoint, connection state and application id.',
    category: 'plugins',
    kind: 'string',
    default: 'Checking host…',
    widget: { type: 'info' },
  },
  {
    id: SETTING_SHARE_STATS,
    title: 'Share listening stats',
    description:
      'Adds a short summary from Sonarium History to the Discord presence when available. Errors are ignored silently.',
    category: 'plugins',
    kind: 'boolean',
    default: true,
    widget: { type: 'toggle' },
  },
  {
    id: SETTING_BUTTON_LABEL,
    title: 'Presence button label',
    description:
      'Label for the first link button on Discord presence (max 32 characters). Ignored when the URL is empty.',
    category: 'plugins',
    kind: 'string',
    default: DEFAULT_BUTTON_LABEL,
    maxLength: 32,
    widget: { type: 'text', placeholder: DEFAULT_BUTTON_LABEL },
  },
  {
    id: SETTING_BUTTON_URL,
    title: 'Presence button URL',
    description:
      'HTTPS link for the first Discord presence button. Leave empty to hide the button.',
    category: 'plugins',
    kind: 'string',
    default: DEFAULT_BUTTON_URL,
    maxLength: 512,
    widget: { type: 'text', placeholder: DEFAULT_BUTTON_URL },
  },
  {
    id: SETTING_BUTTON2_LABEL,
    title: 'Second presence button label',
    description:
      'Optional label for a second Discord presence button (max 32 characters).',
    category: 'plugins',
    kind: 'string',
    default: '',
    maxLength: 32,
    widget: { type: 'text', placeholder: 'Second button label (optional)' },
  },
  {
    id: SETTING_BUTTON2_URL,
    title: 'Second presence button URL',
    description:
      'Optional HTTPS link for a second Discord presence button. Leave empty to hide the button.',
    category: 'plugins',
    kind: 'string',
    default: '',
    maxLength: 512,
    widget: { type: 'text', placeholder: 'https://… (optional)' },
  },
];

type Phase = 'off' | 'waiting' | 'active' | 'paused' | 'error';
type Subscription = () => void;
type InfoSettingId = typeof SETTING_STATUS | typeof SETTING_ENDPOINT;

export type MobileRpcOptions = {
  now?: () => number;
};

const errorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (
    error &&
    typeof error === 'object' &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
};

export const createMobileRpcPlugin = (
  options: MobileRpcOptions = {},
): NuclearPlugin => {
  const now = options.now ?? (() => Date.now());

  let api: NuclearPluginAPI | null = null;
  let host: DiscordPresenceHost | null = null;
  let hostPresent = false;
  let hostAvailable = false;
  let hostStatus: DiscordPresenceHostStatus | null = null;

  let active = false;
  let settingOn = false;
  let sharingStarted = false;
  let phase: Phase = 'off';
  let lastError = '';
  let shareStatsOn = true;
  let buttonLabel = DEFAULT_BUTTON_LABEL;
  let buttonUrl = DEFAULT_BUTTON_URL;
  let button2Label = '';
  let button2Url = '';

  // Incremented on every lifecycle transition and every set, clear or state
  // update that invalidates an in-flight sync.
  let lifecycle = 0;
  let presenceWritten = false;
  let lastSent: DiscordPresenceSnapshot | null = null;
  let lastAttempt: DiscordPresenceSnapshot | null = null;
  let lastAttemptAt = 0;

  let observedPlayback: {
    status: string;
    durationSeconds: number;
    seek: number;
    atMs: number;
  } | null = null;

  let settingUnsubs: Subscription[] = [];
  let watcherUnsubs: Subscription[] = [];
  let syncRunning: Promise<void> | null = null;
  let syncRequested = false;
  let publishChain: Promise<void> = Promise.resolve();
  const diagnostics: Record<InfoSettingId, string | null> = {
    [SETTING_STATUS]: null,
    [SETTING_ENDPOINT]: null,
  };

  const log = (
    level: 'debug' | 'info' | 'warn',
    message: string,
  ): void => {
    try {
      api?.Logger?.[level]?.(`[${PLUGIN_ID}] ${message}`);
    } catch {
      // Logging must never break presence updates.
    }
  };

  const resetConfigSettings = (): void => {
    shareStatsOn = true;
    buttonLabel = DEFAULT_BUTTON_LABEL;
    buttonUrl = DEFAULT_BUTTON_URL;
    button2Label = '';
    button2Url = '';
  };

  const readStringSetting = async (
    currentApi: NuclearPluginAPI,
    id: string,
    fallback: string,
  ): Promise<string> => {
    try {
      const value = await currentApi.Settings.get<SettingValue>(id);
      return typeof value === 'string' ? value : fallback;
    } catch (error) {
      log('debug', `could not read the ${id} setting: ${errorMessage(error)}`);
      return fallback;
    }
  };

  const readBooleanSetting = async (
    currentApi: NuclearPluginAPI,
    id: string,
    fallback: boolean,
  ): Promise<boolean> => {
    try {
      const value = await currentApi.Settings.get<SettingValue>(id);
      return typeof value === 'boolean' ? value : fallback;
    } catch (error) {
      log('debug', `could not read the ${id} setting: ${errorMessage(error)}`);
      return fallback;
    }
  };

  const currentButtons = (): Array<{ label: string; url: string }> => [
    { label: buttonLabel, url: buttonUrl },
    { label: button2Label, url: button2Url },
  ];

  type HistorySummaryHost = {
    getSummary?: (period: string, limit?: number) => Promise<unknown>;
  };

  /**
   * Reads and compacts the History summary for presence stats. Every error,
   * missing API or empty result is treated as "no stats" and never affects the
   * status line or retry logic.
   */
  const readListeningStats = async (
    currentApi: NuclearPluginAPI,
  ): Promise<DiscordPresenceListeningStats | undefined> => {
    if (!shareStatsOn) {
      return undefined;
    }
    try {
      const history = (
        currentApi as unknown as { History?: HistorySummaryHost }
      ).History;
      if (!history || typeof history.getSummary !== 'function') {
        return undefined;
      }
      const raw = await history.getSummary('all', 1);
      const summary = formatListeningSummary(raw);
      return summary ? { summary } : undefined;
    } catch {
      return undefined;
    }
  };

  const computeStatusText = (): string => {
    if (!hostPresent) {
      return unavailableStatusText(null);
    }
    if (!hostAvailable) {
      return unavailableStatusText(hostStatus);
    }
    if (phase === 'error' && lastError) {
      return `${STATUS_ERROR_PREFIX}${lastError}`;
    }
    if (!settingOn) {
      return STATUS_OFF;
    }
    switch (phase) {
      case 'active':
        return STATUS_ACTIVE;
      case 'paused':
        return STATUS_PAUSED;
      case 'waiting':
      case 'off':
      default:
        return STATUS_WAITING;
    }
  };

  const publishDiagnostics = (force = false): Promise<void> => {
    publishChain = publishChain
      .then(async () => {
        const currentApi = api;
        if (!active || !currentApi) {
          return;
        }
        const entries: Array<[InfoSettingId, string]> = [
          [SETTING_STATUS, computeStatusText()],
          [SETTING_ENDPOINT, describeDiscordEndpoint(hostPresent, hostStatus)],
        ];
        for (const [id, value] of entries) {
          if (!force && diagnostics[id] === value) {
            continue;
          }
          diagnostics[id] = value;
          try {
            await currentApi.Settings.set(id, value);
          } catch (error) {
            log(
              'debug',
              `could not write the ${id} diagnostic: ${errorMessage(error)}`,
            );
          }
        }
      })
      .catch(() => undefined);
    return publishChain;
  };

  const readHostStatus = async (): Promise<void> => {
    const currentApi = api;
    host = getDiscordPresenceHost(currentApi);
    hostPresent = host !== null;
    if (!host) {
      hostStatus = null;
      hostAvailable = false;
      return;
    }
    try {
      hostStatus = parseDiscordPresenceStatus(await host.getStatus());
      hostAvailable = hostStatus.available;
    } catch (error) {
      hostStatus = { available: false, reason: errorMessage(error) };
      hostAvailable = false;
    }
  };

  const unsubscribeWatchers = (): void => {
    const unsubs = watcherUnsubs;
    watcherUnsubs = [];
    for (const unsubscribe of unsubs) {
      try {
        unsubscribe();
      } catch {
        // Best-effort cleanup.
      }
    }
  };

  const unsubscribeAll = (): void => {
    const unsubs: Subscription[] = [];
    unsubs.push(...settingUnsubs);
    settingUnsubs = [];
    unsubs.push(...watcherUnsubs);
    watcherUnsubs = [];
    for (const unsubscribe of unsubs) {
      try {
        unsubscribe();
      } catch {
        // Best-effort cleanup.
      }
    }
  };

  const waitForSync = async (): Promise<void> => {
    while (syncRunning) {
      try {
        await syncRunning;
      } catch {
        // requestSync never rejects; this is defensive.
      }
    }
  };

  /**
   * Host playback subscriptions fire on every seek/position update. Only
   * forward real transitions (status, duration, seek jumps) to the RPC path.
   */
  const playbackChanged = (state: PlaybackState): boolean => {
    const nowMs = now();
    const seek =
      typeof state.seek === 'number' && Number.isFinite(state.seek)
        ? state.seek
        : 0;
    const duration =
      typeof state.duration === 'number' &&
      Number.isFinite(state.duration) &&
      state.duration > 0
        ? Math.floor(state.duration)
        : 0;
    const previous = observedPlayback;
    const status = String(state.status);
    observedPlayback = {
      status,
      durationSeconds: duration,
      seek,
      atMs: nowMs,
    };
    if (!previous) {
      return true;
    }
    if (previous.status !== status) {
      return true;
    }
    if (previous.durationSeconds !== duration) {
      return true;
    }
    const elapsedSeconds =
      state.status === 'playing'
        ? Math.max(0, (nowMs - previous.atMs) / 1000)
        : 0;
    const expectedSeek = previous.seek + elapsedSeconds;
    return Math.abs(seek - expectedSeek) > SEEK_TOLERANCE_SECONDS;
  };

  const setError = async (error: unknown): Promise<void> => {
    if (isDiscordPresenceOwnershipError(error)) {
      // Legacy hosts rejected a second writer; the current host is
      // last-writer-wins. Never surface this as a user-facing error.
      phase = 'waiting';
      await publishDiagnostics();
      return;
    }
    const message = errorMessage(error) || 'Discord presence update failed.';
    if (message !== lastError) {
      lastError = message;
      log('warn', `Discord presence update failed: ${message}`);
    }
    phase = 'error';
    await publishDiagnostics();
  };

  const clearPresence = async (run: number): Promise<void> => {
    const currentHost = host;
    if (!currentHost || !hostAvailable || !presenceWritten) {
      if (run === lifecycle && lastSent === null && phase !== 'waiting') {
        phase = 'waiting';
        await publishDiagnostics();
      }
      return;
    }
    try {
      await currentHost.clear();
      if (run !== lifecycle) {
        return;
      }
      presenceWritten = false;
      lastSent = null;
      lastAttempt = null;
      lastError = '';
      phase = 'waiting';
      await publishDiagnostics();
    } catch (error) {
      if (run !== lifecycle) {
        return;
      }
      if (isDiscordPresenceOwnershipError(error)) {
        presenceWritten = false;
        lastSent = null;
        lastAttempt = null;
        lastError = '';
        phase = 'waiting';
        await publishDiagnostics();
        return;
      }
      await setError(error);
    }
  };

  const syncOnce = async (): Promise<void> => {
    const currentApi = api;
    const currentHost = host;
    if (!active || !currentApi || !settingOn) {
      return;
    }
    if (!currentHost || !hostAvailable) {
      return;
    }
    const run = lifecycle;

    let currentItem: Awaited<ReturnType<typeof currentApi.Queue.getCurrentItem>>;
    let playback: PlaybackState;
    try {
      [currentItem, playback] = await Promise.all([
        currentApi.Queue.getCurrentItem(),
        currentApi.Playback.getState(),
      ]);
    } catch (error) {
      if (run !== lifecycle) {
        return;
      }
      await setError(error);
      return;
    }
    if (run !== lifecycle || !active || !settingOn || !hostAvailable) {
      return;
    }

    const nowSeconds = Math.floor(now() / 1000);
    const baseSnapshot = buildNowPlayingSnapshot({
      track: currentItem?.track,
      playback,
      nowSeconds,
    });
    if (!baseSnapshot) {
      await clearPresence(run);
      return;
    }
    const listeningStats = await readListeningStats(currentApi);
    if (run !== lifecycle || !active || !settingOn || !hostAvailable) {
      return;
    }
    const snapshot = buildNowPlayingSnapshot({
      track: currentItem?.track,
      playback,
      nowSeconds,
      buttons: currentButtons(),
      listeningStats,
    });
    if (!snapshot) {
      await clearPresence(run);
      return;
    }
    if (lastSent && isSamePresence(snapshot, lastSent)) {
      const nextPhase = lastSent.isPlaying ? 'active' : 'paused';
      if (phase !== nextPhase) {
        phase = nextPhase;
        await publishDiagnostics();
      }
      return;
    }
    const nowMs = now();
    if (
      lastAttempt &&
      isSamePresence(snapshot, lastAttempt) &&
      nowMs - lastAttemptAt < RETRY_INTERVAL_MS
    ) {
      return;
    }
    lastAttempt = snapshot;
    lastAttemptAt = nowMs;
    try {
      await currentHost.setNowPlaying(snapshot);
      if (run !== lifecycle) {
        return;
      }
      lastSent = snapshot;
      lastAttempt = null;
      presenceWritten = true;
      lastError = '';
      phase = snapshot.isPlaying ? 'active' : 'paused';
      await publishDiagnostics();
    } catch (error) {
      if (run !== lifecycle) {
        return;
      }
      if (isDiscordPresenceOwnershipError(error)) {
        log(
          'info',
          'Discord presence is currently owned by another plugin; will retry.',
        );
        await readHostStatus();
        if (run !== lifecycle || !active || !settingOn) {
          return;
        }
        phase = 'waiting';
        await publishDiagnostics();
        return;
      }
      await setError(error);
    }
  };

  /**
   * Coalesces playback/queue updates into one sync pass at a time. A single
   * pass reads the current item and playback state, then sends at most one
   * host call.
   */
  const requestSync = (): Promise<void> => {
    syncRequested = true;
    if (!syncRunning) {
      syncRunning = (async () => {
        try {
          while (syncRequested) {
            syncRequested = false;
            try {
              await syncOnce();
            } catch (error) {
              log('warn', `presence sync failed: ${errorMessage(error)}`);
            }
          }
        } finally {
          syncRunning = null;
        }
      })();
    }
    return syncRunning;
  };

  const startSharing = async (refreshStatus: boolean): Promise<void> => {
    if (!active || !api) {
      return;
    }
    if (refreshStatus) {
      await readHostStatus();
    }
    if (!active || !settingOn) {
      await publishDiagnostics();
      return;
    }
    if (!host || !hostAvailable) {
      await publishDiagnostics();
      return;
    }

    lifecycle += 1;
    sharingStarted = true;
    observedPlayback = null;
    lastError = '';
    phase = 'waiting';

    if (watcherUnsubs.length === 0) {
      try {
        watcherUnsubs.push(
          api.Playback.subscribe((state) => {
            if (active && settingOn && playbackChanged(state)) {
              void requestSync();
            }
          }),
        );
        watcherUnsubs.push(
          api.Queue.subscribeToCurrentItem(() => {
            if (active && settingOn) {
              void requestSync();
            }
          }),
        );
      } catch (error) {
        log(
          'warn',
          `could not subscribe to playback and queue state: ${errorMessage(error)}`,
        );
        unsubscribeWatchers();
        await publishDiagnostics();
        return;
      }
    }

    await requestSync();
    await publishDiagnostics();
  };

  const stopSharing = async (): Promise<void> => {
    const wasSharing = sharingStarted;
    sharingStarted = false;
    lifecycle += 1;
    syncRequested = false;
    unsubscribeWatchers();
    observedPlayback = null;
    await waitForSync();

    const currentHost = host;
    if (wasSharing && currentHost && hostAvailable) {
      try {
        await currentHost.clear();
      } catch (error) {
        if (!isDiscordPresenceOwnershipError(error)) {
          // Keep presenceWritten so onDisable/onUnload retries the clear.
          await setError(error);
          return;
        }
      }
    }
    presenceWritten = false;
    lastSent = null;
    lastAttempt = null;
    lastError = '';
    phase = 'waiting';
    await publishDiagnostics();
  };

  const onSettingChanged = async (value: unknown): Promise<void> => {
    const next = value === true;
    if (!active || next === settingOn) {
      return;
    }
    settingOn = next;
    if (settingOn) {
      await startSharing(true);
    } else {
      await stopSharing();
    }
  };

  const applyConfigSetting = (id: string, value: unknown): void => {
    if (id === SETTING_SHARE_STATS) {
      shareStatsOn = value === true;
    } else if (id === SETTING_BUTTON_LABEL) {
      buttonLabel = typeof value === 'string' ? value : '';
    } else if (id === SETTING_BUTTON_URL) {
      buttonUrl = typeof value === 'string' ? value : '';
    } else if (id === SETTING_BUTTON2_LABEL) {
      button2Label = typeof value === 'string' ? value : '';
    } else if (id === SETTING_BUTTON2_URL) {
      button2Url = typeof value === 'string' ? value : '';
    }
    if (active && settingOn) {
      void requestSync();
    }
  };

  const cleanup = async (): Promise<void> => {
    if (!api && !active) {
      return;
    }
    const currentApi = api;
    const wasActive = active;
    const wasSharing = sharingStarted || presenceWritten;
    const currentHost = host;
    const couldClear = currentHost !== null && hostAvailable;

    active = false;
    sharingStarted = false;
    lifecycle += 1;
    syncRequested = false;
    unsubscribeAll();
    observedPlayback = null;

    // Let queued diagnostics stop (they check active) and let an in-flight
    // setNowPlaying finish before clearing so it cannot land after the clear.
    await publishChain;
    await waitForSync();

    if (wasSharing && couldClear && currentHost) {
      try {
        await currentHost.clear();
      } catch (error) {
        if (!isDiscordPresenceOwnershipError(error)) {
          log(
            'warn',
            `could not clear Discord presence while disabling: ${errorMessage(error)}`,
          );
        }
      }
    }

    if (currentApi && wasActive) {
      try {
        if (diagnostics[SETTING_STATUS] !== STATUS_DISABLED) {
          diagnostics[SETTING_STATUS] = STATUS_DISABLED;
          await currentApi.Settings.set(SETTING_STATUS, STATUS_DISABLED);
        }
      } catch {
        // The plugin is going away; a stale diagnostic is harmless.
      }
      log('info', 'Discord Rich Presence plugin disabled');
    }

    api = null;
    host = null;
    hostPresent = false;
    hostAvailable = false;
    hostStatus = null;
    settingOn = false;
    phase = 'off';
    lastError = '';
    presenceWritten = false;
    lastSent = null;
    lastAttempt = null;
    lastAttemptAt = 0;
    settingUnsubs = [];
    watcherUnsubs = [];
    resetConfigSettings();
    diagnostics[SETTING_STATUS] = null;
    diagnostics[SETTING_ENDPOINT] = null;
  };

  const onEnable = async (nextApi: NuclearPluginAPI): Promise<void> => {
    api = nextApi;
    active = true;
    settingOn = false;
    sharingStarted = false;
    phase = 'off';
    lastError = '';
    lifecycle += 1;
    presenceWritten = false;
    lastSent = null;
    lastAttempt = null;
    lastAttemptAt = 0;
    observedPlayback = null;
    syncRequested = false;
    host = null;
    hostPresent = false;
    hostAvailable = false;
    hostStatus = null;
    resetConfigSettings();
    diagnostics[SETTING_STATUS] = null;
    diagnostics[SETTING_ENDPOINT] = null;

    try {
      await nextApi.Settings.register(SETTINGS);
    } catch (error) {
      log('warn', `could not register settings: ${errorMessage(error)}`);
    }

    await readHostStatus();

    let enabled = false;
    try {
      enabled = (await nextApi.Settings.get<boolean>(SETTING_ENABLED)) === true;
    } catch (error) {
      log('warn', `could not read the enabled setting: ${errorMessage(error)}`);
    }
    if (!active) {
      return;
    }
    settingOn = enabled;
    shareStatsOn = await readBooleanSetting(nextApi, SETTING_SHARE_STATS, true);
    buttonLabel = await readStringSetting(
      nextApi,
      SETTING_BUTTON_LABEL,
      DEFAULT_BUTTON_LABEL,
    );
    buttonUrl = await readStringSetting(
      nextApi,
      SETTING_BUTTON_URL,
      DEFAULT_BUTTON_URL,
    );
    button2Label = await readStringSetting(
      nextApi,
      SETTING_BUTTON2_LABEL,
      '',
    );
    button2Url = await readStringSetting(nextApi, SETTING_BUTTON2_URL, '');
    if (!active) {
      return;
    }

    const subscribeSetting = (
      id: string,
      listener: (value: unknown) => void,
    ): void => {
      try {
        settingUnsubs.push(
          nextApi.Settings.subscribe<SettingValue>(id, (value) =>
            listener(value),
          ),
        );
      } catch (error) {
        log('warn', `could not watch the ${id} setting: ${errorMessage(error)}`);
      }
    };

    subscribeSetting(SETTING_ENABLED, (value) => {
      void onSettingChanged(value).catch((error) =>
        log(
          'warn',
          `could not apply the enabled setting: ${errorMessage(error)}`,
        ),
      );
    });
    for (const id of [
      SETTING_SHARE_STATS,
      SETTING_BUTTON_LABEL,
      SETTING_BUTTON_URL,
      SETTING_BUTTON2_LABEL,
      SETTING_BUTTON2_URL,
    ]) {
      subscribeSetting(id, (value) => applyConfigSetting(id, value));
    }

    if (settingOn) {
      await startSharing(false);
    } else {
      await publishDiagnostics(true);
    }
    log('info', 'Discord Rich Presence plugin enabled');
  };

  return {
    onEnable,
    onDisable: cleanup,
    onUnload: cleanup,
  };
};

const plugin: NuclearPlugin = createMobileRpcPlugin();

export default plugin;
