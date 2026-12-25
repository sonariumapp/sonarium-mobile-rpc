"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  RETRY_INTERVAL_MS: () => RETRY_INTERVAL_MS,
  SETTINGS: () => SETTINGS,
  SETTING_ENABLED: () => SETTING_ENABLED,
  SETTING_ENDPOINT: () => SETTING_ENDPOINT,
  SETTING_STATUS: () => SETTING_STATUS,
  STATUS_ACTIVE: () => STATUS_ACTIVE,
  STATUS_DISABLED: () => STATUS_DISABLED,
  STATUS_ERROR_PREFIX: () => STATUS_ERROR_PREFIX,
  STATUS_OFF: () => STATUS_OFF,
  STATUS_PAUSED: () => STATUS_PAUSED,
  STATUS_WAITING: () => STATUS_WAITING,
  createMobileRpcPlugin: () => createMobileRpcPlugin,
  default: () => index_default
});
module.exports = __toCommonJS(index_exports);

// src/activity.ts
var MAX_PRESENCE_TEXT_LENGTH = 128;
var SEEK_TOLERANCE_SECONDS = 3;
var text = (value) => typeof value === "string" ? value.trim() : "";
var clampText = (value, max = MAX_PRESENCE_TEXT_LENGTH) => {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("").trimEnd() : value;
};
var positiveSeconds = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return void 0;
  }
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : void 0;
};
var formatTrackArtists = (track) => {
  const names = (track?.artists ?? []).map((artist) => text(artist?.name)).filter((name) => name.length > 0);
  return names.join(", ");
};
var buildNowPlayingSnapshot = (input) => {
  const { track, playback } = input;
  if (!track) {
    return null;
  }
  const status = playback?.status;
  if (status !== "playing" && status !== "paused") {
    return null;
  }
  const isPlaying = status === "playing";
  const title = clampText(text(track.title) || "Unknown title");
  const artist = clampText(formatTrackArtists(track) || "Unknown artist");
  const album = clampText(text(track.album?.title));
  const durationFromPlayback = positiveSeconds(playback?.duration);
  const durationFromTrack = positiveSeconds(
    typeof track.durationMs === "number" ? track.durationMs / 1e3 : void 0
  );
  const durationSeconds = durationFromPlayback ?? durationFromTrack;
  const rawSeek = typeof playback?.seek === "number" && Number.isFinite(playback.seek) && playback.seek > 0 ? Math.floor(playback.seek) : 0;
  const positionSeconds = durationSeconds === void 0 ? rawSeek : Math.min(rawSeek, durationSeconds);
  const nowSeconds = typeof input.nowSeconds === "number" && Number.isFinite(input.nowSeconds) ? Math.floor(input.nowSeconds) : Math.floor(Date.now() / 1e3);
  return {
    title,
    artist,
    ...album ? { album } : {},
    isPlaying,
    positionSeconds,
    ...durationSeconds !== void 0 ? { durationSeconds } : {},
    ...isPlaying ? { startedAt: nowSeconds - positionSeconds } : {}
  };
};
var isSamePresence = (a, b, toleranceSeconds = SEEK_TOLERANCE_SECONDS) => {
  if (a.title !== b.title || a.artist !== b.artist || (a.album ?? "") !== (b.album ?? "") || a.isPlaying !== b.isPlaying || (a.durationSeconds ?? 0) !== (b.durationSeconds ?? 0)) {
    return false;
  }
  if (a.isPlaying) {
    if (a.startedAt !== void 0 && b.startedAt !== void 0) {
      return Math.abs(a.startedAt - b.startedAt) <= toleranceSeconds;
    }
    if (a.startedAt !== void 0 || b.startedAt !== void 0) {
      return false;
    }
  }
  return Math.abs((a.positionSeconds ?? 0) - (b.positionSeconds ?? 0)) <= toleranceSeconds;
};

// src/discord.ts
var PLUGIN_ID = "sonarium-plugin-mobile-rpc";
var HOST_UNSUPPORTED_MESSAGE = "host build does not include Discord RPC support";
var getDiscordPresenceHost = (api) => {
  if (!api || typeof api !== "object" && typeof api !== "function") {
    return null;
  }
  const candidate = api.DiscordPresence;
  if (!candidate || typeof candidate !== "object" && typeof candidate !== "function") {
    return null;
  }
  const record = candidate;
  const getStatus = record.getStatus;
  const setNowPlaying = record.setNowPlaying;
  const clear = record.clear;
  if (typeof getStatus !== "function" || typeof setNowPlaying !== "function" || typeof clear !== "function") {
    return null;
  }
  return {
    getStatus: async () => getStatus.call(candidate),
    setNowPlaying: async (snapshot) => setNowPlaying.call(
      candidate,
      snapshot
    ),
    clear: async () => clear.call(candidate)
  };
};
var readText = (value) => {
  if (typeof value !== "string") {
    return void 0;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
};
var readBoolean = (value) => typeof value === "boolean" ? value : void 0;
var parseDiscordPresenceStatus = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { available: false };
  }
  const record = raw;
  const status = {
    available: record.available === true
  };
  const reason = readText(record.reason);
  if (reason) {
    status.reason = reason;
  }
  const endpoint = readText(record.endpoint);
  if (endpoint) {
    status.endpoint = endpoint;
  }
  const applicationId = readText(record.applicationId);
  if (applicationId) {
    status.applicationId = applicationId;
  }
  const connected = readBoolean(record.connected);
  if (connected !== void 0) {
    status.connected = connected;
  }
  const signedIn = readBoolean(record.signedIn);
  if (signedIn !== void 0) {
    status.signedIn = signedIn;
  }
  const enabled = readBoolean(record.enabled);
  if (enabled !== void 0) {
    status.enabled = enabled;
  }
  const ownerPluginId = record.ownerPluginId;
  if (typeof ownerPluginId === "string" || ownerPluginId === null) {
    status.ownerPluginId = ownerPluginId;
  }
  const lastError = readText(record.lastError);
  if (lastError) {
    status.lastError = lastError;
  }
  return status;
};
var unavailableStatusText = (status) => {
  const reason = status?.reason?.trim().replace(/[.]+$/, "");
  if (!reason || reason.toLowerCase().includes(HOST_UNSUPPORTED_MESSAGE.toLowerCase())) {
    return `Unavailable \u2014 ${HOST_UNSUPPORTED_MESSAGE}.`;
  }
  return `Unavailable \u2014 ${HOST_UNSUPPORTED_MESSAGE} (${reason}).`;
};
var describeDiscordEndpoint = (hostPresent, status) => {
  if (!hostPresent) {
    return unavailableStatusText(null);
  }
  if (!status) {
    return "Checking host\u2026";
  }
  if (!status.available) {
    return unavailableStatusText(status);
  }
  const parts = [
    status.endpoint ?? "Discord Social SDK (host-managed)"
  ];
  if (status.applicationId) {
    parts.push(`app ${status.applicationId}`);
  }
  if (status.connected === true) {
    parts.push("connected");
  } else if (status.connected === false) {
    parts.push("not connected");
  }
  if (status.signedIn === false) {
    parts.push("Discord app not signed in");
  }
  if (status.enabled === false) {
    parts.push("disabled in host");
  }
  if (status.ownerPluginId && status.ownerPluginId !== PLUGIN_ID) {
    parts.push(`owned by ${status.ownerPluginId}`);
  }
  return parts.join(" \xB7 ");
};

// src/index.ts
var SETTING_ENABLED = "enabled";
var SETTING_STATUS = "status";
var SETTING_ENDPOINT = "endpoint";
var STATUS_OFF = "Off \u2014 enable above to share listening activity on Discord.";
var STATUS_DISABLED = "Off \u2014 plugin is disabled.";
var STATUS_WAITING = "Ready \u2014 waiting for playback.";
var STATUS_ACTIVE = "Active \u2014 sharing playback on Discord.";
var STATUS_PAUSED = "Paused \u2014 Discord presence is held without a timer.";
var STATUS_ERROR_PREFIX = "Error \u2014 ";
var RETRY_INTERVAL_MS = 15e3;
var SETTINGS = [
  {
    id: SETTING_ENABLED,
    title: "Share listening activity on Discord",
    description: "Shows the track playing in Sonarium as Discord Rich Presence. Off by default; requires a host build with native Discord RPC support.",
    category: "plugins",
    kind: "boolean",
    default: false,
    widget: { type: "toggle" }
  },
  {
    id: SETTING_STATUS,
    title: "Discord Rich Presence status",
    description: "Read-only. What the plugin last told the host and whether Discord accepted it.",
    category: "plugins",
    kind: "string",
    default: STATUS_OFF,
    widget: { type: "info" }
  },
  {
    id: SETTING_ENDPOINT,
    title: "Discord Rich Presence endpoint",
    description: "Read-only. Host-reported Discord RPC endpoint and connection state.",
    category: "plugins",
    kind: "string",
    default: "Checking host\u2026",
    widget: { type: "info" }
  }
];
var errorMessage = (error) => {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (error && typeof error === "object" && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
};
var createMobileRpcPlugin = (options = {}) => {
  const now = options.now ?? (() => Date.now());
  let api = null;
  let host = null;
  let hostPresent = false;
  let hostAvailable = false;
  let hostStatus = null;
  let active = false;
  let settingOn = false;
  let sharingStarted = false;
  let phase = "off";
  let lastError = "";
  let lifecycle = 0;
  let presenceWritten = false;
  let lastSent = null;
  let lastAttempt = null;
  let lastAttemptAt = 0;
  let observedPlayback = null;
  let settingUnsub = null;
  let watcherUnsubs = [];
  let syncRunning = null;
  let syncRequested = false;
  let publishChain = Promise.resolve();
  const diagnostics = {
    [SETTING_STATUS]: null,
    [SETTING_ENDPOINT]: null
  };
  const log = (level, message) => {
    try {
      api?.Logger?.[level]?.(`[${PLUGIN_ID}] ${message}`);
    } catch {
    }
  };
  const computeStatusText = () => {
    if (!hostPresent) {
      return unavailableStatusText(null);
    }
    if (!hostAvailable) {
      return unavailableStatusText(hostStatus);
    }
    if (phase === "error" && lastError) {
      return `${STATUS_ERROR_PREFIX}${lastError}`;
    }
    if (!settingOn) {
      return STATUS_OFF;
    }
    switch (phase) {
      case "active":
        return STATUS_ACTIVE;
      case "paused":
        return STATUS_PAUSED;
      case "waiting":
      case "off":
      default:
        return STATUS_WAITING;
    }
  };
  const publishDiagnostics = (force = false) => {
    publishChain = publishChain.then(async () => {
      const currentApi = api;
      if (!active || !currentApi) {
        return;
      }
      const entries = [
        [SETTING_STATUS, computeStatusText()],
        [SETTING_ENDPOINT, describeDiscordEndpoint(hostPresent, hostStatus)]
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
            "debug",
            `could not write the ${id} diagnostic: ${errorMessage(error)}`
          );
        }
      }
    }).catch(() => void 0);
    return publishChain;
  };
  const readHostStatus = async () => {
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
  const unsubscribeWatchers = () => {
    const unsubs = watcherUnsubs;
    watcherUnsubs = [];
    for (const unsubscribe of unsubs) {
      try {
        unsubscribe();
      } catch {
      }
    }
  };
  const unsubscribeAll = () => {
    const unsubs = [];
    if (settingUnsub) {
      unsubs.push(settingUnsub);
      settingUnsub = null;
    }
    unsubs.push(...watcherUnsubs);
    watcherUnsubs = [];
    for (const unsubscribe of unsubs) {
      try {
        unsubscribe();
      } catch {
      }
    }
  };
  const waitForSync = async () => {
    while (syncRunning) {
      try {
        await syncRunning;
      } catch {
      }
    }
  };
  const playbackChanged = (state) => {
    const nowMs = now();
    const seek = typeof state.seek === "number" && Number.isFinite(state.seek) ? state.seek : 0;
    const duration = typeof state.duration === "number" && Number.isFinite(state.duration) && state.duration > 0 ? Math.floor(state.duration) : 0;
    const previous = observedPlayback;
    const status = String(state.status);
    observedPlayback = {
      status,
      durationSeconds: duration,
      seek,
      atMs: nowMs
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
    const elapsedSeconds = state.status === "playing" ? Math.max(0, (nowMs - previous.atMs) / 1e3) : 0;
    const expectedSeek = previous.seek + elapsedSeconds;
    return Math.abs(seek - expectedSeek) > SEEK_TOLERANCE_SECONDS;
  };
  const setError = async (error) => {
    const message = errorMessage(error) || "Discord presence update failed.";
    if (message !== lastError) {
      lastError = message;
      log("warn", `Discord presence update failed: ${message}`);
    }
    phase = "error";
    await publishDiagnostics();
  };
  const clearPresence = async (run) => {
    const currentHost = host;
    if (!currentHost || !hostAvailable || !presenceWritten) {
      if (run === lifecycle && lastSent === null && phase !== "waiting") {
        phase = "waiting";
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
      lastError = "";
      phase = "waiting";
      await publishDiagnostics();
    } catch (error) {
      if (run !== lifecycle) {
        return;
      }
      await setError(error);
    }
  };
  const syncOnce = async () => {
    const currentApi = api;
    const currentHost = host;
    if (!active || !currentApi || !settingOn) {
      return;
    }
    if (!currentHost || !hostAvailable) {
      return;
    }
    const run = lifecycle;
    let currentItem;
    let playback;
    try {
      [currentItem, playback] = await Promise.all([
        currentApi.Queue.getCurrentItem(),
        currentApi.Playback.getState()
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
    const snapshot = buildNowPlayingSnapshot({
      track: currentItem?.track,
      playback,
      nowSeconds: Math.floor(now() / 1e3)
    });
    if (!snapshot) {
      await clearPresence(run);
      return;
    }
    if (lastSent && isSamePresence(snapshot, lastSent)) {
      const nextPhase = lastSent.isPlaying ? "active" : "paused";
      if (phase !== nextPhase) {
        phase = nextPhase;
        await publishDiagnostics();
      }
      return;
    }
    const nowMs = now();
    if (lastAttempt && isSamePresence(snapshot, lastAttempt) && nowMs - lastAttemptAt < RETRY_INTERVAL_MS) {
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
      lastError = "";
      phase = snapshot.isPlaying ? "active" : "paused";
      await publishDiagnostics();
    } catch (error) {
      if (run !== lifecycle) {
        return;
      }
      await setError(error);
    }
  };
  const requestSync = () => {
    syncRequested = true;
    if (!syncRunning) {
      syncRunning = (async () => {
        try {
          while (syncRequested) {
            syncRequested = false;
            try {
              await syncOnce();
            } catch (error) {
              log("warn", `presence sync failed: ${errorMessage(error)}`);
            }
          }
        } finally {
          syncRunning = null;
        }
      })();
    }
    return syncRunning;
  };
  const startSharing = async (refreshStatus) => {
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
    lastError = "";
    phase = "waiting";
    if (watcherUnsubs.length === 0) {
      try {
        watcherUnsubs.push(
          api.Playback.subscribe((state) => {
            if (active && settingOn && playbackChanged(state)) {
              void requestSync();
            }
          })
        );
        watcherUnsubs.push(
          api.Queue.subscribeToCurrentItem(() => {
            if (active && settingOn) {
              void requestSync();
            }
          })
        );
      } catch (error) {
        log(
          "warn",
          `could not subscribe to playback and queue state: ${errorMessage(error)}`
        );
        unsubscribeWatchers();
        await publishDiagnostics();
        return;
      }
    }
    await requestSync();
    await publishDiagnostics();
  };
  const stopSharing = async () => {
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
        await setError(error);
        return;
      }
    }
    presenceWritten = false;
    lastSent = null;
    lastAttempt = null;
    lastError = "";
    phase = "waiting";
    await publishDiagnostics();
  };
  const onSettingChanged = async (value) => {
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
  const cleanup = async () => {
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
    await publishChain;
    await waitForSync();
    if (wasSharing && couldClear && currentHost) {
      try {
        await currentHost.clear();
      } catch (error) {
        log(
          "warn",
          `could not clear Discord presence while disabling: ${errorMessage(error)}`
        );
      }
    }
    if (currentApi && wasActive) {
      try {
        if (diagnostics[SETTING_STATUS] !== STATUS_DISABLED) {
          diagnostics[SETTING_STATUS] = STATUS_DISABLED;
          await currentApi.Settings.set(SETTING_STATUS, STATUS_DISABLED);
        }
      } catch {
      }
      log("info", "Discord Rich Presence plugin disabled");
    }
    api = null;
    host = null;
    hostPresent = false;
    hostAvailable = false;
    hostStatus = null;
    settingOn = false;
    phase = "off";
    lastError = "";
    presenceWritten = false;
    lastSent = null;
    lastAttempt = null;
    lastAttemptAt = 0;
    settingUnsub = null;
    watcherUnsubs = [];
    diagnostics[SETTING_STATUS] = null;
    diagnostics[SETTING_ENDPOINT] = null;
  };
  const onEnable = async (nextApi) => {
    api = nextApi;
    active = true;
    settingOn = false;
    sharingStarted = false;
    phase = "off";
    lastError = "";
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
    diagnostics[SETTING_STATUS] = null;
    diagnostics[SETTING_ENDPOINT] = null;
    try {
      await nextApi.Settings.register(SETTINGS);
    } catch (error) {
      log("warn", `could not register settings: ${errorMessage(error)}`);
    }
    await readHostStatus();
    let enabled = false;
    try {
      enabled = await nextApi.Settings.get(SETTING_ENABLED) === true;
    } catch (error) {
      log("warn", `could not read the enabled setting: ${errorMessage(error)}`);
    }
    if (!active) {
      return;
    }
    settingOn = enabled;
    try {
      settingUnsub = nextApi.Settings.subscribe(
        SETTING_ENABLED,
        (value) => {
          void onSettingChanged(value).catch(
            (error) => log(
              "warn",
              `could not apply the enabled setting: ${errorMessage(error)}`
            )
          );
        }
      );
    } catch (error) {
      log("warn", `could not watch the enabled setting: ${errorMessage(error)}`);
    }
    if (settingOn) {
      await startSharing(false);
    } else {
      await publishDiagnostics(true);
    }
    log("info", "Discord Rich Presence plugin enabled");
  };
  return {
    onEnable,
    onDisable: cleanup,
    onUnload: cleanup
  };
};
var plugin = createMobileRpcPlugin();
var index_default = plugin;
