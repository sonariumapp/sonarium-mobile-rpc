import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { zipSync } from 'fflate';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = join(ROOT, 'dist');
const MANIFEST_PATH = join(ROOT, 'package.json');

const CATEGORIES = new Set([
  'streaming',
  'metadata',
  'lyrics',
  'scrobbling',
  'dashboard',
  'playlists',
  'discovery',
  'other',
]);

// Legacy permissions accepted by the community validator, plus the
// capability grants this plugin needs from a host that ships Discord RPC.
const BASE_PERMISSIONS = new Set([
  'none',
  'network',
  'library',
  'history',
  'favorites',
  'playlists',
  'downloads',
  'storage',
  'credentials',
  'shell',
]);
const HOST_PERMISSIONS = new Set(['discord-presence', 'playback', 'queue']);
const PLUGIN_ID = /^(?:nuclear|sonarium)-plugin-[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const FORBIDDEN = [
  [/@tauri-apps/, 'native Tauri APIs'],
  [/from\s+['"]node:/, 'Node built-ins'],
  [/\brequire\s*\(/, 'CommonJS require'],
  [/\beval\s*\(/, 'eval'],
  [/new\s+Function\s*\(/, 'new Function'],
  [/window\.open\s*\(/, 'window.open'],
  [/document\.cookie/, 'document.cookie'],
  [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'],
  [/\bfetch\s*\(/, 'raw fetch; use api.Http.fetch'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
];

// The only allowed network escape hatch is the host's api.Http.fetch.
// Mask that property call before applying the raw-fetch forbidden pattern.
const maskHostHttp = (source) =>
  source.replace(/\.Http\.fetch\s*\(/g, '.Http.__hostFetch(');

const isPermission = (permission) =>
  BASE_PERMISSIONS.has(permission) ||
  HOST_PERMISSIONS.has(permission) ||
  /^network:[a-z0-9.*,-]+$/.test(permission);

const authorName = (author) => {
  if (typeof author === 'string') {
    return author;
  }
  if (author && typeof author === 'object' && typeof author.name === 'string') {
    return author.name;
  }
  return '';
};

const validateManifest = (id, manifest) => {
  const errors = [];
  const fail = (message) => errors.push(`${id}: ${message}`);

  if (!PLUGIN_ID.test(id)) {
    fail('package name must match sonarium-plugin-<slug>');
  }
  if (!VERSION.test(manifest.version ?? '')) {
    fail('version must be semver');
  }
  if (!manifest.description || manifest.description.length < 10) {
    fail('description must be at least 10 characters');
  }
  if (!authorName(manifest.author)) {
    fail('author is required');
  }
  if (!['AGPL-3.0-only', 'GPL-3.0-only', 'MIT'].includes(manifest.license)) {
    fail('license must be AGPL-3.0-only, GPL-3.0-only or MIT');
  }
  const nuclear = manifest.nuclear ?? {};
  if (!nuclear.displayName || typeof nuclear.displayName !== 'string') {
    fail('nuclear.displayName is required');
  }
  const categories = nuclear.categories ?? [];
  if (!Array.isArray(categories) || categories.length === 0) {
    fail('nuclear.categories must be a non-empty array');
  }
  for (const category of categories) {
    if (!CATEGORIES.has(category)) {
      fail(`unknown category "${category}"`);
    }
  }
  for (const permission of nuclear.permissions ?? []) {
    if (!isPermission(permission)) {
      fail(`unknown permission "${permission}"`);
    }
  }
  const main = manifest.main ?? 'index.ts';
  if (main.includes('..') || main.startsWith('/')) {
    fail('main must be a relative path inside the plugin folder');
  }
  if (!existsSync(join(ROOT, main))) {
    fail(`main file "${main}" does not exist`);
  }
  return errors;
};

const scanSource = (label, path) => {
  const errors = [];
  const source = readFileSync(path, 'utf8');
  const scanned = maskHostHttp(source);
  for (const [pattern, name] of FORBIDDEN) {
    if (pattern.test(scanned)) {
      errors.push(`${label}: forbidden ${name}`);
    }
  }
  if (statSync(path).size > 1_000_000) {
    errors.push(`${label}: entry file is larger than 1 MB`);
  }
  return errors;
};

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
const id = manifest.name;
const errors = validateManifest(id, manifest);
if (errors.length === 0) {
  const main = manifest.main ?? 'index.ts';
  errors.push(...scanSource(id, join(ROOT, main)));
}

if (errors.length) {
  console.error('Build failed:\n');
  for (const error of errors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

const outputDir = join(DIST_DIR, id, manifest.version);
const outputFile = join(outputDir, 'index.js');
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

try {
  await build({
    absWorkingDir: ROOT,
    entryPoints: [join(ROOT, manifest.main ?? 'index.ts')],
    outfile: outputFile,
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    legalComments: 'none',
    external: [
      '@nuclearplayer/*',
      'react',
      'react-dom',
      'react/jsx-runtime',
    ],
  });
} catch (error) {
  console.error(`Build failed:\n\n  - ${id}: ${error.message}`);
  process.exit(1);
}

const bundleErrors = scanSource(`${id} bundle`, outputFile);
if (bundleErrors.length) {
  console.error('Build failed:\n');
  for (const error of bundleErrors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

// Local midnight so fflate's DOS timestamp is identical in every timezone.
const zipDate = new Date(2020, 0, 1, 0, 0, 0);
const files = {
  'package.json': [
    new TextEncoder().encode(
      JSON.stringify({ ...manifest, main: 'index.js' }, null, 2) + '\n',
    ),
    { mtime: zipDate },
  ],
  'index.js': [new Uint8Array(readFileSync(outputFile)), { mtime: zipDate }],
};
const assetsDir = join(ROOT, 'assets');
if (existsSync(assetsDir)) {
  for (const name of readdirSync(assetsDir).sort()) {
    files[`assets/${name}`] = [
      new Uint8Array(readFileSync(join(assetsDir, name))),
      { mtime: zipDate },
    ];
  }
}

const zip = zipSync(files, { level: 9 });
if (zip.byteLength > 2_000_000) {
  console.error(`Build failed:\n\n  - ${id}: packaged zip is larger than 2 MB`);
  process.exit(1);
}
const zipPath = join(outputDir, 'plugin.zip');
writeFileSync(zipPath, zip);
const sha256 = createHash('sha256').update(zip).digest('hex');

console.log(`built ${id}@${manifest.version}`);
console.log(`  bundle: ${outputFile}`);
console.log(`  zip:    ${zipPath}`);
console.log(`  sha256: ${sha256}`);
