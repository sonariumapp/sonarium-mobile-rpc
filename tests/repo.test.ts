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
    expect(manifest.version).toBe('0.2.2');
    expect(manifest.license).toBe('AGPL-3.0-only');
    expect(manifest.main).toBe('src/index.ts');
    expect(manifest.nuclear.displayName).toBe('Sonarium Mobile RPC');
    expect(manifest.nuclear.categories).toEqual(['other']);
    expect(manifest.nuclear.platforms).toEqual(['android']);
    expect(manifest.nuclear.permissions).toEqual([
      DISCORD_PRESENCE_PERMISSION,
      'playback',
      'queue',
      'network:fluxer.com,*.fluxer.com,fluxer.app,api.fluxer.app,api.stoat.chat',
    ]);
    expect(manifest.nuclear.permissions).not.toContain('network');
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

  it('only uses the host Api.Http fetch and no raw network or native escape hatches', () => {
    const sourceFiles = (relative: string): string[] => {
      const entries = readdirSync(`${root}/${relative}`, {
        withFileTypes: true,
      });
      return entries.flatMap((entry) => {
        const path = `${relative}/${entry.name}`;
        return entry.isDirectory()
          ? sourceFiles(path)
          : path.endsWith('.ts')
            ? [path]
            : [];
      });
    };
    const files = sourceFiles('src');
    expect(files).toContain('src/index.ts');
    expect(files).toContain('src/activity.ts');
    expect(files).toContain('src/providers/fluxer.ts');
    expect(files).toContain('src/providers/stoat.ts');
    expect(files).toContain('src/orp.ts');
    expect(files).toContain('src/links.ts');
    for (const file of files) {
      const source = read(file).replace(/\.Http\.fetch\s*\(/g, '.Http.__hostFetch(');
      for (const [pattern, label] of FORBIDDEN_SOURCE) {
        expect(pattern.test(source), `${file} uses ${label}`).toBe(false);
      }
    }
  });
});
