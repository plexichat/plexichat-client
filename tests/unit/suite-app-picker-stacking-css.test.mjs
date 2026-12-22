/**
 * PlexiSuite app-picker stacking regression.
 *
 * `.suite-app-picker` is the waffle's anchored dialog: in suite.html it is a
 * sibling of `.suite-main` under `.suite-frame`, and neither `.suite-main` nor
 * `.suite-stage` / `.plexisuite-content` creates a stacking context. The picker
 * therefore competes in the root stacking context with the app surfaces it is
 * meant to cover -- `.plexistash-panel` at --z-overlay (500) and
 * `.plexisum-panel` at --z-modal (1000). With --z-dropdown (100) those panels
 * paint over the open picker, hiding its upper rows and swallowing clicks.
 * Give it the same dialog tier as the other suite dialogs (--z-modal): above
 * app content, still below the hardcoded workspace modals.
 *
 * Stylesheets are read from the committed HEAD blobs, so a staged/stale
 * working-tree copy cannot mask the change. Plain-text CSS assertions only --
 * no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.UI246_REPO || fileURLToPath(new URL('../..', import.meta.url));
const GIT_ENV = { ...process.env };
delete GIT_ENV.GIT_DIR;
delete GIT_ENV.GIT_WORK_TREE;
delete GIT_ENV.GIT_INDEX_FILE;

function headBlob(path) {
  return execFileSync('git', ['show', `HEAD:${path}`], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
  });
}

// Local verification hook: point at a candidate fixed blob without touching
// the working tree. Normal runs (and CI) leave it unset and read HEAD.
const shellCss = process.env.UI246_SHELL_CSS
  ? fs.readFileSync(process.env.UI246_SHELL_CSS, 'utf8')
  : headBlob('src/css/layout/suite-shell.css');
const variables = headBlob('src/css/base/variables.css');
const stashCss = headBlob('src/css/suite/plexistash.css');
const sumCss = headBlob('src/css/suite/plexisum.css');

function plain(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

function blockFor(source, selector) {
  const css = plain(source);
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
  assert.ok(match, `missing CSS rule: ${selector}`);
  const open = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  assert.fail(`unterminated CSS block: ${selector}`);
}

function zToken(name) {
  const m = new RegExp(`--${name}:\\s*(\\d+)\\s*;`).exec(plain(variables));
  assert.ok(m, `missing --${name} in the shared z-index scale`);
  return Number(m[1]);
}

test('the app picker is an anchored popup in the root stacking context', () => {
  const picker = blockFor(shellCss, '.suite-app-picker');
  assert.match(picker, /position:\s*absolute\s*;/, 'the picker is anchored under .suite-frame');
  assert.match(picker, /top:\s*14px\s*;/, 'anchoring geometry is unchanged');
  assert.match(picker, /inset-inline-start:\s*84px\s*;/, 'anchoring geometry is unchanged');
});

test('app surfaces the picker must cover sit at --z-overlay / --z-modal', () => {
  assert.match(blockFor(stashCss, '.plexistash-panel'), /z-index:\s*var\(--z-overlay/,
    'the Stash panel is a sibling surface the picker must cover');
  assert.match(blockFor(sumCss, '.plexisum-panel'), /z-index:\s*var\(--z-modal\)/,
    'the Sum panel is a sibling surface the picker must cover');
  assert.ok(zToken('z-modal') > zToken('z-overlay'), 'dialog tier clears overlay content');
  assert.ok(zToken('z-overlay') > zToken('z-dropdown'), 'app content already clears --z-dropdown');
});

test('the picker stacks at the dialog tier, not the dropdown tier', () => {
  const picker = blockFor(shellCss, '.suite-app-picker');
  assert.match(picker, /z-index:\s*var\(--z-modal\)\s*;/,
    'the role="dialog" picker must use the shared --z-modal dialog tier');
  assert.doesNotMatch(picker, /z-index:\s*var\(--z-dropdown/,
    '--z-dropdown (100) is below the app surfaces the picker has to cover');
});
