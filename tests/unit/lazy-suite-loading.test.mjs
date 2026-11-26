/**
 * Critical-path guard for the PlexiSuite launcher graph.
 *
 * entry-main.js used to import suite/launcher.js statically, which pulled the
 * Suite workspaces and formula engine into the chat shell's initial chunk.
 * entry-suite.js (suite.html) legitimately keeps the eager import. These
 * assertions keep the chat import lazy while preserving the synchronously
 * installed window opener shims.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const main = read('src/js/entry-main.js');
const suite = read('src/js/entry-suite.js');
const adapter = read('src/js/lazy-suite.js');

test('suite launcher is not on the chat initial import graph', () => {
  assert.doesNotMatch(main, /import\s+['"]\.\/suite\/launcher['"]/);
  assert.match(main, /import\s+['"]\.\/lazy-suite['"]/);
  // The standalone suite shell still bootstrap-imports the launcher.
  assert.match(suite, /import\s+['"]\.\/suite\/launcher['"]/);
});

test('suite globals are installed synchronously by the adapter', () => {
  for (const name of ['openSuiteHome', 'closeSuiteShell', 'initSuiteLauncher']) {
    assert.match(adapter, new RegExp(`window\\.${name}\\s*=`));
  }
});

test('launcher uses one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/suite\/launcher\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('deep links and the launcher button trigger the lazy fetch', () => {
  assert.match(adapter, /PLEXISUITE_INITIAL_HASH/);
  assert.match(adapter, /addEventListener\(['"]hashchange['"]/);
  assert.match(adapter, /#plexisuite-home-btn/);
});

test('PERF-10 editor imports are untouched', () => {
  for (const source of [main, suite]) {
    assert.match(source, /import\s+['"]\.\/lazy-editors['"]/);
    for (const mod of ['artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard']) {
      assert.doesNotMatch(source, new RegExp(`import\\s+['"]\\./${mod}['"]`));
    }
  }
});
