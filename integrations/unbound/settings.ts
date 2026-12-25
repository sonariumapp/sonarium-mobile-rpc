import { defineSettings, setting } from '@unbound-app/settings/schema';

export default defineSettings({
	bridgeUrl: setting.string({
		default: 'http://127.0.0.1:38471',
		title: 'BRIDGE_URL',
		subtitle: 'BRIDGE_URL_SUBTITLE',
		displayAs: 'url',
	}),
	applicationId: setting.string({
		default: '0',
		title: 'APP_ID',
		subtitle: 'APP_ID_SUBTITLE',
	}),
});
