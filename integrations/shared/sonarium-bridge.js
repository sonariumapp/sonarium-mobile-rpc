/**
 * Runtime-agnostic helpers for the optional Sonarium local now-playing bridge.
 *
 * This file is intentionally plain ESM JavaScript with no Node or bundler
 * dependencies so the same logic can be copied into an Unbound addon, a
 * Valenced plugin, or a built-in Raincord plugin. It only talks to the
 * loopback bridge URL it is given; it never reads or asks for Discord account
 * tokens, OAuth credentials, or debugger/eval sockets.
 */

export const BRIDGE_SCHEMA_VERSION = 1;
export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:38471';
export const PRESENCE_PATH = '/api/v1/presence';
export const POLL_INTERVAL_MS = 16_000;
export const SEEK_TOLERANCE_MS = 3_000;
export const MAX_ACTIVITY_TEXT_LENGTH = 128;
export const DEFAULT_APPLICATION_ID = '0';
export const DEFAULT_ACTIVITY_NAME = 'Sonarium';
export const BRIDGE_FETCH_TIMEOUT_MS = 5_000;

const readText = (value) =>
  typeof value === 'string' ? value.trim() : '';

const clampText = (value, max = MAX_ACTIVITY_TEXT_LENGTH) => {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : value;
};

const readFiniteNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const readPositiveNumber = (value) => {
  const number = readFiniteNumber(value);
  return number !== undefined && number > 0 ? number : undefined;
};

const readHttpUrl = (value) => {
  const text = readText(value);
  if (!text || !/^https?:\/\/\S+$/i.test(text)) {
    return undefined;
  }
  return text;
};

const errorText = (error) =>
  error instanceof Error && error.message ? error.message : String(error);

/**
 * Validates and normalizes a `GET /api/v1/presence` response body.
 * Returns null when the payload is not a schemaVersion 1 bridge response.
 */
export function normalizeBridgePresence(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  if (raw.schemaVersion !== BRIDGE_SCHEMA_VERSION) {
    return null;
  }
  const status = raw.status;
  if (status !== 'playing' && status !== 'paused' && status !== 'stopped') {
    return null;
  }
  const updatedAtMs = readPositiveNumber(raw.updatedAtMs);
  const rawPosition = readFiniteNumber(raw.positionMs);
  if (updatedAtMs === undefined || rawPosition === undefined || rawPosition < 0) {
    return null;
  }
  const rawDuration = readPositiveNumber(raw.durationMs);
  const durationMs = rawDuration !== undefined ? Math.floor(rawDuration) : null;
  const positionMs = Math.min(
    Math.floor(rawPosition),
    durationMs !== null ? durationMs : Math.floor(rawPosition),
  );
  const startedAtMs = readPositiveNumber(raw.startedAtMs);
  const revision = readText(raw.revision);

  const base = {
    schemaVersion: BRIDGE_SCHEMA_VERSION,
    status,
    track: null,
    positionMs,
    durationMs,
    updatedAtMs: Math.floor(updatedAtMs),
    ...(startedAtMs !== undefined ? { startedAtMs: Math.floor(startedAtMs) } : {}),
    ...(revision ? { revision } : {}),
  };

  if (status === 'stopped') {
    return base;
  }

  const rawTrack = raw.track;
  if (!rawTrack || typeof rawTrack !== 'object' || Array.isArray(rawTrack)) {
    return null;
  }
  const title = clampText(readText(rawTrack.title) || 'Unknown title');
  const artist = clampText(readText(rawTrack.artist) || 'Unknown artist');
  const album = clampText(readText(rawTrack.album));
  const artworkUrl = readHttpUrl(rawTrack.artworkUrl);
  return {
    ...base,
    track: {
      title,
      artist,
      ...(album ? { album } : {}),
      ...(artworkUrl ? { artworkUrl } : {}),
    },
  };
}

/**
 * Maps a normalized bridge presence to the activity object dispatched through
 * Discord's LOCAL_ACTIVITY_UPDATE action. Returns null unless a track should be
 * shown. Paused presence carries no timestamps so Discord does not run a timer.
 */
export function buildDiscordActivity(presence, options = {}) {
  if (
    !presence ||
    presence.status === 'stopped' ||
    !presence.track ||
    (presence.status !== 'playing' && presence.status !== 'paused')
  ) {
    return null;
  }
  const applicationId =
    readText(options.applicationId) || DEFAULT_APPLICATION_ID;
  const nowMs =
    readFiniteNumber(options.nowMs) !== undefined
      ? Math.floor(options.nowMs)
      : Math.floor(Date.now());
  const track = presence.track;
  const title = clampText(readText(track.title) || 'Unknown title');
  const artist = clampText(readText(track.artist) || 'Unknown artist');
  const album = clampText(readText(track.album));
  const state = clampText(album ? `${artist} — ${album}` : artist);

  const activity = {
    application_id: applicationId,
    name: DEFAULT_ACTIVITY_NAME,
    type: 2, // Listening
    flags: 1, // Instance
    details: title,
    state,
  };

  if (presence.status === 'playing') {
    const positionMs = Math.max(0, Math.floor(readFiniteNumber(presence.positionMs) ?? 0));
    const fallbackStart = nowMs - positionMs;
    const rawStart =
      readPositiveNumber(presence.startedAtMs) !== undefined
        ? Math.floor(presence.startedAtMs)
        : fallbackStart;
    const start = Math.min(rawStart, nowMs);
    const timestamps = { start };
    const durationMs = readPositiveNumber(presence.durationMs);
    if (durationMs !== undefined) {
      const end = start + Math.floor(durationMs);
      if (end > start) {
        timestamps.end = end;
      }
    }
    activity.timestamps = timestamps;
  }

  const assetId = readText(options.assetId);
  if (assetId) {
    activity.assets = {
      large_image: assetId,
      large_text: clampText(album ? `${title} — ${album}` : title),
    };
  }

  return activity;
}

/**
 * True when two mapped activities are equivalent for LOCAL_ACTIVITY_UPDATE
 * purposes. Natural playback ticks drift the computed start by a fraction of a
 * second and are ignored; seeks beyond the tolerance, metadata changes,
 * pause/resume, duration changes and asset changes are dispatched.
 */
export function isSameDiscordActivity(
  a,
  b,
  toleranceMs = SEEK_TOLERANCE_MS,
) {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  if (
    a.application_id !== b.application_id ||
    a.name !== b.name ||
    a.type !== b.type ||
    a.flags !== b.flags ||
    a.details !== b.details ||
    a.state !== b.state
  ) {
    return false;
  }
  if (
    (a.assets?.large_image ?? null) !== (b.assets?.large_image ?? null) ||
    (a.assets?.large_text ?? null) !== (b.assets?.large_text ?? null)
  ) {
    return false;
  }
  const aHasTimer =
    !!a.timestamps && typeof a.timestamps.start === 'number';
  const bHasTimer =
    !!b.timestamps && typeof b.timestamps.start === 'number';
  if (aHasTimer !== bHasTimer) {
    return false;
  }
  if (aHasTimer) {
    if (Math.abs(a.timestamps.start - b.timestamps.start) > toleranceMs) {
      return false;
    }
    const aEnd =
      typeof a.timestamps.end === 'number' ? a.timestamps.end : null;
    const bEnd =
      typeof b.timestamps.end === 'number' ? b.timestamps.end : null;
    if ((aEnd === null) !== (bEnd === null)) {
      return false;
    }
    if (aEnd !== null && Math.abs(aEnd - bEnd) > toleranceMs) {
      return false;
    }
  }
  return true;
}

/**
 * Wraps Discord's asset manager module (`getAssetIds` / `fetchAssetIds`) in a
 * best-effort, bounded cache. Any lookup failure resolves to undefined so the
 * activity can still be dispatched without an image.
 */
export function createAssetResolver(assetManager, options = {}) {
  const maxEntries =
    typeof options.maxEntries === 'number' &&
    Number.isFinite(options.maxEntries) &&
    options.maxEntries > 0
      ? Math.floor(options.maxEntries)
      : 32;
  const cache = new Map();

  return async (applicationId, candidate) => {
    const key = readText(candidate);
    if (!key || !assetManager) {
      return undefined;
    }
    const appId = readText(applicationId) || DEFAULT_APPLICATION_ID;
    const cacheKey = `${appId}\u0000${key}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    let resolved;
    try {
      if (typeof assetManager.getAssetIds === 'function') {
        const ids = await assetManager.getAssetIds(appId, [key]);
        if (Array.isArray(ids) && typeof ids[0] === 'string' && ids[0]) {
          resolved = ids[0];
        }
      }
      if (!resolved && typeof assetManager.fetchAssetIds === 'function') {
        const ids = await assetManager.fetchAssetIds(appId, [key]);
        if (Array.isArray(ids) && typeof ids[0] === 'string' && ids[0]) {
          resolved = ids[0];
        }
      }
    } catch {
      resolved = undefined;
    }

    if (resolved) {
      if (cache.size >= maxEntries) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
          cache.delete(oldest);
        }
      }
      cache.set(cacheKey, resolved);
    }
    return resolved;
  };
}

async function defaultFetchJson(url) {
  if (typeof fetch !== 'function') {
    throw new Error('fetch is not available in this runtime');
  }
  let controller = null;
  let timeoutId = null;
  if (typeof AbortController === 'function') {
    controller = new AbortController();
    timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // Best-effort timeout.
      }
    }, BRIDGE_FETCH_TIMEOUT_MS);
  }
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    });
    if (!response || !response.ok) {
      throw new Error(
        `bridge request failed${response ? ` (HTTP ${response.status})` : ''}`,
      );
    }
    return await response.json();
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Polls the loopback bridge and dispatches LOCAL_ACTIVITY_UPDATE payloads via
 * the supplied `dispatch(activityOrNull)` callback.
 *
 * - immediate poll on start, then one poll per interval (default 16 s), never
 *   overlapping;
 * - dispatches only when the mapped activity changes (3 s seek tolerance);
 * - dispatches null once when the bridge reports stopped, becomes unreachable,
 *   returns an invalid payload, or when stop() is called after an activity was
 *   shown;
 * - catches every error so timer callbacks never throw.
 */
export function createBridgePoller(options = {}) {
  const bridgeUrl = readText(options.bridgeUrl) || DEFAULT_BRIDGE_URL;
  const applicationId =
    readText(options.applicationId) || DEFAULT_APPLICATION_ID;
  const intervalMs =
    typeof options.intervalMs === 'number' &&
    Number.isFinite(options.intervalMs) &&
    options.intervalMs > 0
      ? Math.floor(options.intervalMs)
      : POLL_INTERVAL_MS;
  const now =
    typeof options.now === 'function' ? options.now : () => Date.now();
  const fetchJson =
    typeof options.fetchJson === 'function'
      ? options.fetchJson
      : defaultFetchJson;
  const dispatch =
    typeof options.dispatch === 'function'
      ? options.dispatch
      : () => undefined;
  const resolveAsset =
    typeof options.resolveAsset === 'function'
      ? options.resolveAsset
      : async () => undefined;
  const logger = options.logger || {};
  const setTimer =
    typeof options.setTimer === 'function'
      ? options.setTimer
      : (fn, ms) => setTimeout(fn, ms);
  const clearTimer =
    typeof options.clearTimer === 'function'
      ? options.clearTimer
      : (id) => clearTimeout(id);

  const url = `${bridgeUrl.replace(/\/+$/, '')}${PRESENCE_PATH}`;
  let timerId = null;
  let running = false;
  let generation = 0;
  let inFlight = null;
  let lastActivity = null;
  let lastError = '';

  const log = (level, message) => {
    try {
      const fn = logger[level];
      if (typeof fn === 'function') {
        fn(message);
      }
    } catch {
      // Logging must never break polling.
    }
  };

  const safeDispatch = async (activity) => {
    try {
      await dispatch(activity);
      return true;
    } catch (error) {
      log(
        'warn',
        `[sonarium-bridge] could not dispatch LOCAL_ACTIVITY_UPDATE: ${errorText(error)}`,
      );
      return false;
    }
  };

  const clearShownPresence = async () => {
    if (lastActivity === null) {
      return;
    }
    if (await safeDispatch(null)) {
      lastActivity = null;
    }
  };

  const poll = () => {
    if (!running) {
      return inFlight ?? Promise.resolve();
    }
    if (inFlight) {
      return inFlight;
    }
    const gen = generation;
    inFlight = (async () => {
      try {
        const raw = await fetchJson(url);
        if (!running || gen !== generation) {
          return;
        }
        const presence = normalizeBridgePresence(raw);
        if (!presence) {
          throw new Error('bridge returned an invalid presence payload');
        }
        if (lastError) {
          log('info', '[sonarium-bridge] bridge is responding again');
          lastError = '';
        }
        if (presence.status === 'stopped' || !presence.track) {
          await clearShownPresence();
          return;
        }

        let assetId;
        const candidate = presence.track.artworkUrl;
        if (candidate) {
          try {
            assetId = await resolveAsset(candidate, applicationId);
          } catch {
            assetId = undefined;
          }
          if (!running || gen !== generation) {
            return;
          }
        }

        const activity = buildDiscordActivity(presence, {
          applicationId,
          nowMs: now(),
          assetId,
        });
        if (!activity) {
          await clearShownPresence();
          return;
        }
        if (
          lastActivity &&
          isSameDiscordActivity(lastActivity, activity)
        ) {
          return;
        }
        const ok = await safeDispatch(activity);
        if (!ok) {
          return;
        }
        // Record even if stop() raced with the dispatch so stop() clears the
        // activity that just reached Discord.
        lastActivity = activity;
      } catch (error) {
        if (!running || gen !== generation) {
          return;
        }
        const message = errorText(error);
        if (message !== lastError) {
          lastError = message;
          log('warn', `[sonarium-bridge] ${message}`);
        }
        await clearShownPresence();
      } finally {
        if (gen === generation) {
          inFlight = null;
        }
      }
    })();
    return inFlight;
  };

  const scheduleNext = (gen) => {
    if (!running || gen !== generation) {
      return;
    }
    timerId = setTimer(() => {
      timerId = null;
      if (!running || gen !== generation) {
        return;
      }
      void poll().finally(() => scheduleNext(gen));
    }, intervalMs);
  };

  const start = () => {
    if (running) {
      return Promise.resolve();
    }
    running = true;
    generation += 1;
    const gen = generation;
    lastError = '';
    log('debug', `[sonarium-bridge] polling ${url} every ${intervalMs} ms`);
    return poll().finally(() => scheduleNext(gen));
  };

  const stop = async () => {
    if (!running && !inFlight) {
      return;
    }
    running = false;
    generation += 1;
    if (timerId !== null) {
      try {
        clearTimer(timerId);
      } catch {
        // Best-effort timer cleanup.
      }
      timerId = null;
    }
    const pending = inFlight;
    if (pending) {
      try {
        await pending;
      } catch {
        // poll never rejects, but stay defensive.
      }
    }
    inFlight = null;
    await clearShownPresence();
    log('info', '[sonarium-bridge] stopped');
  };

  const getState = () => ({
    running,
    url,
    hasActivity: lastActivity !== null,
    lastError,
  });

  return { start, stop, refresh: poll, getState };
}
