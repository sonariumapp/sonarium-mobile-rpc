export const BRIDGE_SCHEMA_VERSION: 1;
export const DEFAULT_BRIDGE_URL: string;
export const PRESENCE_PATH: string;
export const POLL_INTERVAL_MS: number;
export const SEEK_TOLERANCE_MS: number;
export const MAX_ACTIVITY_TEXT_LENGTH: number;
export const DEFAULT_APPLICATION_ID: string;
export const DEFAULT_ACTIVITY_NAME: string;
export const BRIDGE_FETCH_TIMEOUT_MS: number;

export type BridgePresenceStatus = 'playing' | 'paused' | 'stopped';

export type BridgeTrack = {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
};

export type BridgePresence = {
  schemaVersion: 1;
  status: BridgePresenceStatus;
  track: BridgeTrack | null;
  positionMs: number;
  durationMs: number | null;
  updatedAtMs: number;
  startedAtMs?: number;
  revision?: string;
};

export type DiscordActivityAssets = {
  large_image: string;
  large_text: string;
};

export type DiscordActivity = {
  application_id: string;
  name: string;
  type: number;
  flags: number;
  details: string;
  state: string;
  timestamps?: { start: number; end?: number };
  assets?: DiscordActivityAssets;
};

export type AssetManager = {
  getAssetIds?(applicationId: string, keys: string[]): Promise<unknown> | unknown;
  fetchAssetIds?(applicationId: string, keys: string[]): Promise<unknown> | unknown;
};

export type AssetResolver = (
  applicationId: string,
  candidate: string,
) => Promise<string | undefined>;

export type BridgeLogger = {
  debug?(message: string): void;
  info?(message: string): void;
  warn?(message: string): void;
};

export type BridgePollerOptions = {
  bridgeUrl?: string;
  applicationId?: string;
  intervalMs?: number;
  now?: () => number;
  fetchJson?: (url: string) => Promise<unknown>;
  resolveAsset?: AssetResolver;
  dispatch?: (activity: DiscordActivity | null) => unknown | Promise<unknown>;
  logger?: BridgeLogger;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

export type BridgePollerState = {
  running: boolean;
  url: string;
  hasActivity: boolean;
  lastError: string;
};

export type BridgePoller = {
  start(): Promise<void>;
  stop(): Promise<void>;
  refresh(): Promise<void>;
  getState(): BridgePollerState;
};

export function normalizeBridgePresence(raw: unknown): BridgePresence | null;
export function buildDiscordActivity(
  presence: BridgePresence | null | undefined,
  options?: {
    applicationId?: string;
    nowMs?: number;
    assetId?: string;
  },
): DiscordActivity | null;
export function isSameDiscordActivity(
  a: DiscordActivity | null | undefined,
  b: DiscordActivity | null | undefined,
  toleranceMs?: number,
): boolean;
export function createAssetResolver(
  assetManager: AssetManager | null | undefined,
  options?: { maxEntries?: number },
): AssetResolver;
export function createBridgePoller(
  options?: BridgePollerOptions,
): BridgePoller;
