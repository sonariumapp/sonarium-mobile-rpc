import { Dispatcher } from '@valenced/discord/common/flux';
import { lookupModule } from '@valenced/modules/finders';
import { withProps } from '@valenced/modules/finders/filters';

import {
	createAssetResolver,
	createBridgePoller,
	DEFAULT_APPLICATION_ID,
	DEFAULT_BRIDGE_URL,
} from '../../shared/sonarium-bridge.js';

// Configure before building, or replace with a settings component later.
const BRIDGE_URL = DEFAULT_BRIDGE_URL;
const APPLICATION_ID = DEFAULT_APPLICATION_ID;
const SOCKET_ID = 'sonarium.rich-presence';

let current = null;

function findAssetManager() {
	try {
		const result = lookupModule(withProps('fetchAssetIds', 'getAssetIds'));
		const exports = Array.isArray(result) ? result[0] : undefined;
		if (!exports) {
			return undefined;
		}
		if (typeof exports.fetchAssetIds === 'function' || typeof exports.getAssetIds === 'function') {
			return exports;
		}
		const fallback = exports.default;
		if (
			fallback &&
			(typeof fallback.fetchAssetIds === 'function' ||
				typeof fallback.getAssetIds === 'function')
		) {
			return fallback;
		}
	} catch {
		// Asset lookup is best-effort.
	}
	return undefined;
}

function dispatchActivity(activity) {
	return Dispatcher.dispatch({
		type: 'LOCAL_ACTIVITY_UPDATE',
		activity,
		socketId: SOCKET_ID,
	});
}

async function startPresence() {
	if (current) {
		const previous = current;
		current = null;
		await previous.stop();
	}
	const poller = createBridgePoller({
		bridgeUrl: BRIDGE_URL,
		applicationId: APPLICATION_ID,
		resolveAsset: createAssetResolver(findAssetManager()),
		dispatch: dispatchActivity,
		logger: {
			debug: (message) => console.log(message),
			info: (message) => console.log(message),
			warn: (message) => console.warn(message),
		},
	});
	current = poller;
	await poller.start();
}

async function stopPresence() {
	const active = current;
	current = null;
	if (active) {
		await active.stop();
	}
}

export default plugin({
	start() {
		return startPresence();
	},
	stop() {
		return stopPresence();
	},
});
