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
  DEFAULT_BUTTON_LABEL: () => DEFAULT_BUTTON_LABEL,
  DEFAULT_BUTTON_URL: () => DEFAULT_BUTTON_URL,
  RETRY_INTERVAL_MS: () => RETRY_INTERVAL_MS,
  SETTINGS: () => SETTINGS,
  SETTING_BUTTON2_LABEL: () => SETTING_BUTTON2_LABEL,
  SETTING_BUTTON2_URL: () => SETTING_BUTTON2_URL,
  SETTING_BUTTON_LABEL: () => SETTING_BUTTON_LABEL,
  SETTING_BUTTON_URL: () => SETTING_BUTTON_URL,
  SETTING_ENABLED: () => SETTING_ENABLED,
  SETTING_ENDPOINT: () => SETTING_ENDPOINT,
  SETTING_SHARE_STATS: () => SETTING_SHARE_STATS,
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
var MAX_LISTENING_SUMMARY_LENGTH = 64;
var MAX_BUTTON_LABEL_LENGTH = 32;
var MAX_BUTTON_URL_LENGTH = 512;
var MAX_PRESENCE_BUTTONS = 2;
var SEEK_TOLERANCE_SECONDS = 3;
var text = (value) => typeof value === "string" ? value.trim() : "";
var clampText = (value, max = MAX_PRESENCE_TEXT_LENGTH) => {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join("").trimEnd() : value;
};
var validHttpUrl = (value, maxLength) => {
  const candidate = text(value);
  if (!candidate) {
    return void 0;
  }
  if (maxLength !== void 0 && candidate.length > maxLength) {
    return void 0;
  }
  return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(candidate) ? candidate : void 0;
};
var positiveSeconds = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return void 0;
  }
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : void 0;
};
var nonNegativeInteger = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return void 0;
  }
  return Math.floor(value);
};
var formatTrackArtists = (track) => {
  const names = (track?.artists ?? []).map((artist) => text(artist?.name)).filter((name) => name.length > 0);
  return names.join(", ");
};
var pickTrackArtworkUrl = (track) => {
  const items = track?.artwork?.items;
  if (!Array.isArray(items)) {
    return void 0;
  }
  for (const item of items) {
    const url = validHttpUrl(item?.url);
    if (url) {
      return url;
    }
  }
  return void 0;
};
var normalizePresenceButtons = (buttons) => {
  const result = [];
  if (!Array.isArray(buttons)) {
    return result;
  }
  for (const button of buttons) {
    if (result.length >= MAX_PRESENCE_BUTTONS) {
      break;
    }
    if (!button || typeof button !== "object") {
      continue;
    }
    const url = validHttpUrl(button.url, MAX_BUTTON_URL_LENGTH);
    if (!url) {
      continue;
    }
    const label = clampText(
      text(button.label) || "Sonarium",
      MAX_BUTTON_LABEL_LENGTH
    );
    if (!label) {
      continue;
    }
    result.push({ label, url });
  }
  return result;
};
var normalizeListeningStats = (stats) => {
  if (!stats || typeof stats !== "object") {
    return void 0;
  }
  const summary = clampText(
    text(stats.summary).replace(/\s+/g, " "),
    MAX_LISTENING_SUMMARY_LENGTH
  );
  const totalPlays = nonNegativeInteger(stats.totalPlays);
  const artistPlays = nonNegativeInteger(stats.artistPlays);
  if (!summary && totalPlays === void 0 && artistPlays === void 0) {
    return void 0;
  }
  return {
    ...summary ? { summary } : {},
    ...totalPlays !== void 0 ? { totalPlays } : {},
    ...artistPlays !== void 0 ? { artistPlays } : {}
  };
};
var formatListeningSummary = (raw) => {
  if (typeof raw !== "string") {
    return void 0;
  }
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0);
  if (!firstLine) {
    return void 0;
  }
  const colon = firstLine.indexOf(":");
  const afterColon = colon >= 0 ? firstLine.slice(colon + 1) : firstLine;
  const compact = afterColon.replace(/\s+/g, " ").trim().replace(/^[•·\-–—]\s*/, "").replace(/[.;,]+$/, "").trim();
  if (!compact) {
    return void 0;
  }
  return clampText(compact, MAX_LISTENING_SUMMARY_LENGTH);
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
  const artworkUrl = pickTrackArtworkUrl(track);
  const trackUrl = validHttpUrl(input.trackUrl);
  const buttons = normalizePresenceButtons(input.buttons);
  const listeningStats = normalizeListeningStats(input.listeningStats);
  return {
    title,
    artist,
    ...album ? { album } : {},
    ...artworkUrl ? { artworkUrl } : {},
    ...trackUrl ? { trackUrl } : {},
    ...buttons.length > 0 ? { buttons } : {},
    ...listeningStats ? { listeningStats } : {},
    isPlaying,
    positionSeconds,
    ...durationSeconds !== void 0 ? { durationSeconds } : {},
    ...isPlaying ? { startedAt: nowSeconds - positionSeconds } : {}
  };
};
var sameButtons = (a, b) => {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) {
    return false;
  }
  return left.every(
    (button, index) => button.label === right[index]?.label && button.url === right[index]?.url
  );
};
var sameListeningStats = (a, b) => (a?.summary ?? "") === (b?.summary ?? "") && (a?.totalPlays ?? null) === (b?.totalPlays ?? null) && (a?.artistPlays ?? null) === (b?.artistPlays ?? null);
var isSamePresence = (a, b, toleranceSeconds = SEEK_TOLERANCE_SECONDS) => {
  if (a.title !== b.title || a.artist !== b.artist || (a.album ?? "") !== (b.album ?? "") || (a.artworkUrl ?? "") !== (b.artworkUrl ?? "") || (a.trackUrl ?? "") !== (b.trackUrl ?? "") || !sameButtons(a.buttons, b.buttons) || !sameListeningStats(a.listeningStats, b.listeningStats) || a.isPlaying !== b.isPlaying || (a.durationSeconds ?? 0) !== (b.durationSeconds ?? 0)) {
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
var isDiscordPresenceOwnershipError = (error) => {
  if (!error || typeof error !== "object") {
    return false;
  }
  return error.code === "discord-presence-owned";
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
var SETTING_SHARE_STATS = "shareStats";
var SETTING_BUTTON_LABEL = "buttonLabel";
var SETTING_BUTTON_URL = "buttonUrl";
var SETTING_BUTTON2_LABEL = "button2Label";
var SETTING_BUTTON2_URL = "button2Url";
var DEFAULT_BUTTON_LABEL = "Get Sonarium";
var DEFAULT_BUTTON_URL = "https://sonariumapp.github.io/";
var STATUS_OFF = "Off \u2014 enable above to share listening activity on Discord.";
var STATUS_DISABLED = "Off \u2014 plugin is disabled.";
var STATUS_WAITING = "Ready \u2014 waiting for playback.";
var STATUS_ACTIVE = "Active \u2014 sharing playback on Discord.";
var STATUS_PAUSED = "Paused \u2014 showing a fixed elapsed/remaining time.";
var STATUS_ERROR_PREFIX = "Error \u2014 ";
var RETRY_INTERVAL_MS = 15e3;
var SETTINGS = [
  {
    id: SETTING_ENABLED,
    title: "Share listening activity on Discord",
    description: "Shows the track playing in Sonarium as Discord Rich Presence. Off by default; requires a Sonarium build with Discord RPC support (desktop or Android).",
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
    description: "Read-only. Host-reported Discord bridge endpoint, connection state and application id.",
    category: "plugins",
    kind: "string",
    default: "Checking host\u2026",
    widget: { type: "info" }
  },
  {
    id: SETTING_SHARE_STATS,
    title: "Share listening stats",
    description: "Adds a short summary from Sonarium History to the Discord presence when available. Errors are ignored silently.",
    category: "plugins",
    kind: "boolean",
    default: true,
    widget: { type: "toggle" }
  },
  {
    id: SETTING_BUTTON_LABEL,
    title: "Presence button label",
    description: "Label for the first link button on Discord presence (max 32 characters). Ignored when the URL is empty.",
    category: "plugins",
    kind: "string",
    default: DEFAULT_BUTTON_LABEL,
    maxLength: 32,
    widget: { type: "text", placeholder: DEFAULT_BUTTON_LABEL }
  },
  {
    id: SETTING_BUTTON_URL,
    title: "Presence button URL",
    description: "HTTPS link for the first Discord presence button. Leave empty to hide the button.",
    category: "plugins",
    kind: "string",
    default: DEFAULT_BUTTON_URL,
    maxLength: 512,
    widget: { type: "text", placeholder: DEFAULT_BUTTON_URL }
  },
  {
    id: SETTING_BUTTON2_LABEL,
    title: "Second presence button label",
    description: "Optional label for a second Discord presence button (max 32 characters).",
    category: "plugins",
    kind: "string",
    default: "",
    maxLength: 32,
    widget: { type: "text", placeholder: "Second button label (optional)" }
  },
  {
    id: SETTING_BUTTON2_URL,
    title: "Second presence button URL",
    description: "Optional HTTPS link for a second Discord presence button. Leave empty to hide the button.",
    category: "plugins",
    kind: "string",
    default: "",
    maxLength: 512,
    widget: { type: "text", placeholder: "https://\u2026 (optional)" }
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
  let shareStatsOn = true;
  let buttonLabel = DEFAULT_BUTTON_LABEL;
  let buttonUrl = DEFAULT_BUTTON_URL;
  let button2Label = "";
  let button2Url = "";
  let lifecycle = 0;
  let presenceWritten = false;
  let lastSent = null;
  let lastAttempt = null;
  let lastAttemptAt = 0;
  let observedPlayback = null;
  let settingUnsubs = [];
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
  const resetConfigSettings = () => {
    shareStatsOn = true;
    buttonLabel = DEFAULT_BUTTON_LABEL;
    buttonUrl = DEFAULT_BUTTON_URL;
    button2Label = "";
    button2Url = "";
  };
  const readStringSetting = async (currentApi, id, fallback) => {
    try {
      const value = await currentApi.Settings.get(id);
      return typeof value === "string" ? value : fallback;
    } catch (error) {
      log("debug", `could not read the ${id} setting: ${errorMessage(error)}`);
      return fallback;
    }
  };
  const readBooleanSetting = async (currentApi, id, fallback) => {
    try {
      const value = await currentApi.Settings.get(id);
      return typeof value === "boolean" ? value : fallback;
    } catch (error) {
      log("debug", `could not read the ${id} setting: ${errorMessage(error)}`);
      return fallback;
    }
  };
  const currentButtons = () => [
    { label: buttonLabel, url: buttonUrl },
    { label: button2Label, url: button2Url }
  ];
  const readListeningStats = async (currentApi) => {
    if (!shareStatsOn) {
      return void 0;
    }
    try {
      const history = currentApi.History;
      if (!history || typeof history.getSummary !== "function") {
        return void 0;
      }
      const raw = await history.getSummary("all", 1);
      const summary = formatListeningSummary(raw);
      return summary ? { summary } : void 0;
    } catch {
      return void 0;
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
    unsubs.push(...settingUnsubs);
    settingUnsubs = [];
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
    if (isDiscordPresenceOwnershipError(error)) {
      phase = "waiting";
      await publishDiagnostics();
      return;
    }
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
      if (isDiscordPresenceOwnershipError(error)) {
        presenceWritten = false;
        lastSent = null;
        lastAttempt = null;
        lastError = "";
        phase = "waiting";
        await publishDiagnostics();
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
    const nowSeconds = Math.floor(now() / 1e3);
    const baseSnapshot = buildNowPlayingSnapshot({
      track: currentItem?.track,
      playback,
      nowSeconds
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
      listeningStats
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
      if (isDiscordPresenceOwnershipError(error)) {
        log(
          "info",
          "Discord presence is currently owned by another plugin; will retry."
        );
        await readHostStatus();
        if (run !== lifecycle || !active || !settingOn) {
          return;
        }
        phase = "waiting";
        await publishDiagnostics();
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
        if (!isDiscordPresenceOwnershipError(error)) {
          await setError(error);
          return;
        }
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
  const applyConfigSetting = (id, value) => {
    if (id === SETTING_SHARE_STATS) {
      shareStatsOn = value === true;
    } else if (id === SETTING_BUTTON_LABEL) {
      buttonLabel = typeof value === "string" ? value : "";
    } else if (id === SETTING_BUTTON_URL) {
      buttonUrl = typeof value === "string" ? value : "";
    } else if (id === SETTING_BUTTON2_LABEL) {
      button2Label = typeof value === "string" ? value : "";
    } else if (id === SETTING_BUTTON2_URL) {
      button2Url = typeof value === "string" ? value : "";
    }
    if (active && settingOn) {
      void requestSync();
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
        if (!isDiscordPresenceOwnershipError(error)) {
          log(
            "warn",
            `could not clear Discord presence while disabling: ${errorMessage(error)}`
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
    settingUnsubs = [];
    watcherUnsubs = [];
    resetConfigSettings();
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
    resetConfigSettings();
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
    shareStatsOn = await readBooleanSetting(nextApi, SETTING_SHARE_STATS, true);
    buttonLabel = await readStringSetting(
      nextApi,
      SETTING_BUTTON_LABEL,
      DEFAULT_BUTTON_LABEL
    );
    buttonUrl = await readStringSetting(
      nextApi,
      SETTING_BUTTON_URL,
      DEFAULT_BUTTON_URL
    );
    button2Label = await readStringSetting(
      nextApi,
      SETTING_BUTTON2_LABEL,
      ""
    );
    button2Url = await readStringSetting(nextApi, SETTING_BUTTON2_URL, "");
    if (!active) {
      return;
    }
    const subscribeSetting = (id, listener) => {
      try {
        settingUnsubs.push(
          nextApi.Settings.subscribe(
            id,
            (value) => listener(value)
          )
        );
      } catch (error) {
        log("warn", `could not watch the ${id} setting: ${errorMessage(error)}`);
      }
    };
    subscribeSetting(SETTING_ENABLED, (value) => {
      void onSettingChanged(value).catch(
        (error) => log(
          "warn",
          `could not apply the enabled setting: ${errorMessage(error)}`
        )
      );
    });
    for (const id of [
      SETTING_SHARE_STATS,
      SETTING_BUTTON_LABEL,
      SETTING_BUTTON_URL,
      SETTING_BUTTON2_LABEL,
      SETTING_BUTTON2_URL
    ]) {
      subscribeSetting(id, (value) => applyConfigSetting(id, value));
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
