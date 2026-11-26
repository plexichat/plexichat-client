/**
 * Critical-path guard for the ArtifactPanel modal shell.
 *
 * entry-main.js used to import artifact-panel.js statically. That put the
 * draggable/resizable modal shell and its inlined stylesheet on every chat
 * load, although the panel is only opened by the artifact editors and the
 * Suite artifact workspace (both already lazy chunks). The editor/Suite
 * loaders now fetch the panel before mounting their view; the standalone
 * Suite entry keeps a synchronous import. Scalar/source assertions only --
 * no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const main = read('src/js/entry-main.js');
const suite = read('src/js/entry-suite.js');
const adapter = read('src/js/lazy-artifact-panel.js');
const editors = read('src/js/lazy-editors.js');
const launcher = read('src/js/lazy-suite.js');

test('the artifact panel shell is not on the chat initial import graph', () => {
  assert.match(main, /import\s+['"]\.\/artifacts['"]/);
  assert.doesNotMatch(main, /import\s+['"]\.\/artifact-panel['"]/);
  assert.match(main, /import\s+['"]\.\/lazy-artifact-panel['"]/);
  // The standalone Suite shell still bootstrap-imports the panel view.
  assert.match(suite, /import\s+['"]\.\/artifact-panel['"]/);
});

test('the panel chunk uses one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/artifact-panel\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('every lazy view fetches the panel before mounting its own chunk', () => {
  assert.match(editors, /import\s*\{[^}]*loadArtifactPanel[^}]*\}\s*from\s*['"]\.\/lazy-artifact-panel\.js['"]/);
  assert.match(editors, /\.then\(\(\) => loadArtifactPanel\(\)\)/);
  assert.match(launcher, /import\s*\{[^}]*loadArtifactPanel[^}]*\}\s*from\s*['"]\.\/lazy-artifact-panel\.js['"]/);
  assert.match(launcher, /loadArtifactPanel\(\)\s*\.then\(\(\) => import\(['"]\.\/suite\/launcher\.js['"]\)\)/);
});

test('earlier lazy-loading guards stay untouched', () => {
  assert.match(main, /import\s+['"]\.\/lazy-suite['"]/);
  assert.match(main, /import\s+['"]\.\/lazy-editors['"]/);
  assert.match(main, /import\s+['"]\.\/servers['"]/);
  for (const mod of ['suite/launcher', 'artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard']) {
    assert.doesNotMatch(main, new RegExp(`import\\s+['"]\\./${mod}['"]`));
  }
});
