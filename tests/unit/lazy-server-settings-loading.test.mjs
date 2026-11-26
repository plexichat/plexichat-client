/**
 * Critical-path guard for the Server Settings modal graph.
 *
 * entry-main.js imports ./servers, which used to import server-settings-ui.js
 * statically. That put the modal shell plus the AutoMod editor on every chat
 * load although Settings is opened rarely. The opener must stay available
 * synchronously via window.openServerSettings; the view chunk is fetched on
 * first open and cached. Scalar/source assertions only -- no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entry = read('src/js/entry-main.js');
const servers = read('src/js/servers.js');
const unread = read('src/js/modules/servers/parts/server-unread-create.js');
const adapter = read('src/js/modules/servers/parts/lazy-server-settings.js');

test('server settings view is not on the chat initial import graph', () => {
  assert.match(entry, /import\s+['"]\.\/servers['"]/);
  assert.doesNotMatch(servers, /import\s+['"]\.\/modules\/servers\/parts\/server-settings-ui(\.js)?['"]/);
  assert.match(servers, /import\s+['"]\.\/modules\/servers\/parts\/lazy-server-settings(\.js)?['"]/);
  assert.match(servers, /export\s*\{\s*openServerSettings\s*\}\s*from\s*['"]\.\/modules\/servers\/parts\/lazy-server-settings\.js['"]/);
  assert.doesNotMatch(unread, /from\s+['"]\.\/server-settings-ui(\.js)?['"]/);
  assert.doesNotMatch(unread, /window\.openServerSettings\s*=/);
});

test('the settings opener is installed synchronously by the adapter', () => {
  assert.match(adapter, /window\.openServerSettings\s*=\s*openServerSettings/);
  assert.match(adapter, /async function openServerSettings/);
});

test('the view chunk uses one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/server-settings-ui\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('earlier lazy-loading guards stay untouched', () => {
  assert.match(entry, /import\s+['"]\.\/lazy-suite['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-editors['"]/);
  for (const mod of ['suite/launcher', 'artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard']) {
    assert.doesNotMatch(entry, new RegExp(`import\\s+['"]\\./${mod}['"]`));
  }
});
