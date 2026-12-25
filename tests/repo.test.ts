import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  DISCORD_PRESENCE_PERMISSION,
  PLUGIN_ID,
} from '../src/discord';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) =>
  readFileSync(`${root}/${relative}`, 'utf8');

const FORBIDDEN_SOURCE = [
  [/\bfetch\s*\(/, 'raw fetch'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bapi\.Http\b/, 'api.Http'],
  [/@tauri-apps/, 'Tauri APIs'],
  [/from\s+['"]node:/, 'Node built-ins'],
  [/\brequire\s*\(/, 'CommonJS require'],
  [/\beval\s*\(/, 'eval'],
  [/new\s+Function\s*\(/, 'new Function'],
  [/\blocalStorage\b/, 'localStorage'],
] as const;

describe('repository', () => {
  it('has a valid sonarium plugin manifest', () => {
    const manifest = JSON.parse(read('package.json'));
    expect(manifest.name).toBe(PLUGIN_ID);
    expect(manifest.version).toBe('0.1.1');
    expect(manifest.license).toBe('AGPL-3.0-only');
    expect(manifest.main).toBe('src/index.ts');
    expect(manifest.nuclear.displayName).toBe('Discord Rich Presence');
    expect(manifest.nuclear.categories).toEqual(['other']);
    expect(manifest.nuclear.platforms).toEqual(['desktop', 'android']);
    expect(manifest.nuclear.permissions).toEqual([
      DISCORD_PRESENCE_PERMISSION,
      'playback',
      'queue',
      'history',
    ]);
    expect(
      manifest.nuclear.permissions.some((permission: string) =>
        permission.startsWith('network'),
      ),
    ).toBe(false);
    expect(manifest.scripts.test).toBeTruthy();
    expect(manifest.scripts['type-check']).toBeTruthy();
    expect(manifest.scripts.build).toBeTruthy();
    expect(() => read(manifest.main)).not.toThrow();
  });

  it('ships the full AGPL-3.0 license text', () => {
    const license = read('LICENSE');
    expect(license).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
    expect(license).toContain('Version 3, 19 November 2007');
    expect(license.length).toBeGreaterThan(30_000);
  });

  it('source never references network or native escape hatches', () => {
    const files = readdirSync(`${root}/src`).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(files).toContain('index.ts');
    expect(files).toContain('activity.ts');
    for (const file of files) {
      const source = read(`src/${file}`);
      for (const [pattern, label] of FORBIDDEN_SOURCE) {
        expect(pattern.test(source), `${file} uses ${label}`).toBe(false);
      }
    }
  });
});
