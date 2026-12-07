/**
 * The standalone Plexiscript editor shell is a full-height layout container.
 * It declared only `height:100vh`, which on mobile browsers includes the area
 * behind the browser chrome, so the bottom of the editor (status bar) was
 * overlapped. A `height:100dvh` declaration after the `100vh` fallback makes
 * the shell track the visible viewport on mobile while desktop geometry is
 * unchanged (100dvh === 100vh there). Engines without dvh keep the 100vh
 * fallback.
 *
 * Reads the committed source from the HEAD blob via `git cat-file`.
 * String/scalar assertions only - no DOM, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function committedSource(path) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return execFileSync('git', ['cat-file', 'blob', `HEAD:${path}`], {
    cwd: ROOT,
    encoding: 'utf8',
    env,
  });
}

const SOURCE = committedSource('src/js/plexiscript.js');

function editorShellStyle() {
  const marker = '<div role="main" style="';
  const start = SOURCE.indexOf(marker);
  assert.notEqual(start, -1, 'Plexiscript editor shell container not found in committed source');
  const contentStart = start + marker.length;
  const end = SOURCE.indexOf('"', contentStart);
  assert.notEqual(end, -1, 'unterminated editor shell style attribute');
  return SOURCE.slice(contentStart, end);
}

test('editor shell keeps its flex layout and plain 100vh fallback', () => {
  const style = editorShellStyle();
  assert.match(style, /display:flex;flex-direction:column;/, 'editor shell flex layout must be preserved');
  assert.match(style, /height:100vh;/, 'plain 100vh fallback must be kept for engines without dvh');
});

test('editor shell declares 100dvh after the 100vh fallback', () => {
  const style = editorShellStyle();
  const vh = style.indexOf('height:100vh;');
  const dvh = style.indexOf('height:100dvh;');
  assert.notEqual(vh, -1, 'height:100vh fallback is required');
  assert.notEqual(dvh, -1, 'height:100dvh is required so mobile browser chrome does not overlap content');
  assert.ok(vh < dvh, '100dvh must follow the 100vh fallback so dvh wins where supported');
});
