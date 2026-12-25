import { createPluginStore } from "@api/storage";
import { logger } from "@lib/utils/logger";
import { findByProps } from "@metro";
import { FluxDispatcher } from "@metro/common";
import { definePlugin } from "@plugins";

import {
    createAssetResolver,
    createBridgePoller,
    DEFAULT_APPLICATION_ID,
    DEFAULT_BRIDGE_URL,
    type BridgePoller,
    type DiscordActivity,
} from "../../../../shared/sonarium-bridge.js";

const SOCKET_ID = "SonariumBridge@Rain";
const DISCORD_ANDROID_PID = 1608;

export interface SonariumBridgeSettings {
    bridgeUrl: string;
    applicationId: string;
}

export const {
    useStore: useSonariumBridgeSettings,
    settings: sonariumBridgeSettings,
} = createPluginStore<SonariumBridgeSettings>("sonariumBridge", {
    bridgeUrl: DEFAULT_BRIDGE_URL,
    applicationId: DEFAULT_APPLICATION_ID,
});

const assetManager = findByProps("getAssetIds", "fetchAssetIds");
const resolveAsset = createAssetResolver(assetManager);

let current: BridgePoller | null = null;

function dispatchActivity(activity: DiscordActivity | null): void {
    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity,
        pid: DISCORD_ANDROID_PID,
        socketId: SOCKET_ID,
    });
}

export default definePlugin({
    name: "Sonarium Rich Presence Bridge",
    description:
        "Shares the track playing in Sonarium through a loopback now-playing bridge.",
    author: [{ name: "Sonarium", id: 0n }],
    id: "richpresence-bridge",
    version: "0.1.0",
    start() {
        const state = useSonariumBridgeSettings.getState();
        current = createBridgePoller({
            bridgeUrl: state.bridgeUrl,
            applicationId: state.applicationId,
            resolveAsset,
            dispatch: dispatchActivity,
            logger: {
                debug: (message) => logger.log(message),
                info: (message) => logger.log(message),
                warn: (message) => logger.warn(message),
            },
        });
        void current.start();
    },
    stop() {
        const active = current;
        current = null;
        if (active) {
            void active.stop();
        }
    },
});
