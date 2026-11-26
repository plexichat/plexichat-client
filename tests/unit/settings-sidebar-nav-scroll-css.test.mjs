/**
 * Settings sidebar scroll guard for short viewports.
 *
 * The settings shell is fixed-height (`.settings-page { overflow: hidden }`,
 * `.settings-container { height: 100dvh }`) and only `.settings-main` scrolled.
 * `.settings-sidebar` stacks four `.nav-section` groups, a divider and Log Out;
 * on a ~768px-tall desktop viewport that column is taller than the shell, so
 * the PlexiSuite links and Log Out were clipped with no way to scroll to them.
 * The mobile drawer already declared `overflow-y: auto`; add the same to the
 * desktop sidebar. Scalar CSS/HTML assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const sidebar = read('../../src/css/layout/sidebar.css');
const grid = read('../../src/css/layout/grid.css');
const html = read('../../src/settings.html');
const plain = sidebar.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
  const marker = `${selector} {`;
  const start = plain.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return plain.slice(open + 1, close);
}

test('settings shell is fixed-height and cannot scroll as a whole', () => {
  assert.match(
    grid.replace(/\/\*[\s\S]*?\*\//g, ''),
    /\.settings-page\s*\{[^}]*overflow:\s*hidden\s*;/m,
    'the body clips overflow, so an over-tall sidebar cannot be scrolled by the page',
  );
  assert.match(
    grid.replace(/\/\*[\s\S]*?\*\//g, ''),
    /\.settings-container\s*\{[^}]*height:\s*100dvh\s*;/m,
    'the settings shell is exactly one viewport tall',
  );
});

test('the sidebar holds enough nav groups to exceed a short viewport', () => {
  const sections = html.match(/class="nav-section"/g) || [];
  assert.ok(sections.length >= 4, `expected at least 4 nav sections, found ${sections.length}`);
  const links = html.match(/data-section="/g) || [];
  assert.ok(links.length >= 15, `expected at least 15 section links, found ${links.length}`);
  assert.match(html, /id="logout-btn"/, 'Log Out sits below the nav sections');
});

test('the desktop settings sidebar scrolls its own column', () => {
  const rule = blockFor('.settings-sidebar');
  assert.match(rule, /overflow-y:\s*auto\s*;/, 'sidebar must be a vertical scroll container');
  // Existing geometry and ink are preserved.
  assert.match(rule, /width:\s*var\(--channel-sidebar-width\)\s*;/);
  assert.match(rule, /background:\s*var\(--bg-secondary\)\s*;/);
  assert.match(rule, /padding:\s*20px\s*;/);
  assert.match(rule, /display:\s*flex\s*;/);
  assert.match(rule, /flex-direction:\s*column\s*;/);
});

test('the main pane keeps its own scroll and the nav stays pinned', () => {
  const main = read('../../src/css/layout/main-content.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(main, /\.settings-main\s*\{[^}]*overflow-y:\s*auto\s*;/m, 'content pane still scrolls');
  const nav = blockFor('.settings-nav');
  assert.match(nav, /flex:\s*1\s*;/, 'nav still fills the sidebar column');
  assert.doesNotMatch(nav, /overflow/, 'overflow belongs on the sidebar, not the nav');
});
