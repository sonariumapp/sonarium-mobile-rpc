import { flux, metro } from '@unbound-app/api';
import { settings } from '@unbound-app/settings';

import {
	createAssetResolver,
	createBridgePoller,
	DEFAULT_APPLICATION_ID,
	DEFAULT_BRIDGE_URL,
	type BridgePoller,
	type DiscordActivity,
} from '../../../shared/sonarium-bridge.js';

const SOCKET_ID = 'sonarium.rich-presence';

declare module '@unbound-app/api/flux' {
	interface FluxActions {
		LOCAL_ACTIVITY_UPDATE: {
			activity: DiscordActivity | null;
			socketId: string;
		};
	}
}

let current: BridgePoller | null = null;

/**
 * Dispatches Discord's internal Flux action. The LocalActivity store is made
 * non-lazy before the first dispatch so the update is not dropped.
 */
function dispatchActivity(activity: DiscordActivity | null): Promise<void> {
	try {
		flux.getStore('LocalActivity', { lazy: false });
	} catch (error) {
		logger.warn('Sonarium bridge: LocalActivity store was not available.', error);
	}
	return flux.dispatch({
		type: 'LOCAL_ACTIVITY_UPDATE',
		activity,
		socketId: SOCKET_ID,
	});
}

export function startPresence(): void {
	if (current) {
		void current.stop();
		current = null;
	}

	const bridgeUrl = settings.bridgeUrl.trim() || DEFAULT_BRIDGE_URL;
	const applicationId =
		settings.applicationId.trim() || DEFAULT_APPLICATION_ID;
	const assetManager = metro.findByProps('fetchAssetIds', 'getAssetIds');
	const resolveAsset = createAssetResolver(assetManager);

	const poller = createBridgePoller({
		bridgeUrl,
		applicationId,
		resolveAsset,
		dispatch: dispatchActivity,
		logger: {
			debug: (message) => logger.debug(message),
			info: (message) => logger.info(message),
			warn: (message) => logger.warn(message),
		},
	});
	current = poller;
	void poller.start();
}

export async function stopPresence(): Promise<void> {
	const active = current;
	current = null;
	if (active) {
		await active.stop();
	}
}
