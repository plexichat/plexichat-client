/**
 * Critical-path guard for the four artifact editors.
 *
 * entry-main.js and entry-suite.js used to import artifact-editor.js,
 * plexiscribe.js, plexiscript.js and whiteboard.js statically. Together those
 * modules pull in all of @codemirror/* and @lezer/*, so every page paid for
 * the editor graph before anyone opened an artifact. These assertions keep the
 * imports lazy while preserving the synchronously-installed window adapters.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entries = ['src/js/entry-main.js', 'src/js/entry-suite.js'].map(read);
const adapters = read('src/js/lazy-editors.js');

const EDITORS = ['artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard'];

test('editor modules are not on the initial import graph', () => {
  for (const source of entries) {
    for (const mod of EDITORS) {
      assert.doesNotMatch(source, new RegExp(`import\\s+['"]\\./${mod}['"]`), `${mod} must load on demand`);
    }
    assert.match(source, /import\s+['"]\.\/lazy-editors['"]/);
  }
});

test('editor globals are installed synchronously by the adapter', () => {
  for (const name of ['ArtifactEditor', 'PlexiscriptManager', 'PlexiscribeManager', 'WhiteboardManager']) {
    assert.match(adapters, new RegExp(`window\\.${name}\\s*=`));
  }
  for (const name of [
    'openArtifactEditor', 'openArtifactEditorForAttachment',
    'openPlexiscript', 'createPlexiscript',
    'openPlexiscribe', 'createPlexiscribe',
    'openWhiteboard', 'createWhiteboard',
  ]) {
    assert.match(adapters, new RegExp(`window\\.${name}\\s*=`));
  }
});

test('each editor uses one cached dynamic import', () => {
  for (const mod of EDITORS) {
    assert.match(adapters, new RegExp(`import\\(['"]\\./${mod}\\.js['"]\\)`));
  }
  assert.match(adapters, /const pending = new Map\(\)/);
  assert.match(adapters, /pending\.delete\(name\)/); // retry after a failed fetch
});

test('remote ops do not download an unopened editor', () => {
  assert.match(adapters, /const manager = ready\.get\(name\)/);
  assert.match(adapters, /return manager \? manager\[method\]\(\.\.\.args\) : undefined/);
});
