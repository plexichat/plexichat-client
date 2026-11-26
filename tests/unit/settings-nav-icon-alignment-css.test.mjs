/**
 * Settings sidebar navigation icon alignment guard.
 * Scalar CSS/HTML/token assertions only -- no happy-dom construction or deep diff.
 *
 * Six links in the settings sidebar lead with a Phosphor icon (Documentation
 * plus the five PlexiSuite sections). `.settings-nav a` was a plain block
 * link, so the icon and its label sat on the line-box baseline separated by a
 * single authored text space. The rule now makes each link a flex row that
 * vertically centres glyph and label and collapses the whitespace-only text
 * node into one --space-sm gap. Text-only links keep their exact appearance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SIDEBAR = new URL('../../src/css/layout/sidebar.css', import.meta.url);
const HTML = new URL('../../src/settings.html', import.meta.url);
const VARS = new URL('../../src/css/base/variables.css', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(css, selector) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in sidebar.css`);
  return m[1];
}

test('the settings sidebar renders icon-bearing nav links', () => {
  const html = readFileSync(HTML, 'utf8');
  const icons = html.match(/<i class="ph ph-[^"]+"><\/i>/g) || [];
  assert.ok(icons.length >= 5, `expected at least 5 Phosphor nav icons, found ${icons.length}`);
  const navLinks = html.match(/class="settings-nav-link"/g) || [];
  assert.ok(navLinks.length >= 5, `expected at least 5 settings-nav-link anchors, found ${navLinks.length}`);
  for (const label of ['Documentation', 'Sum', 'Scribe', 'Script', 'Board', 'Stash']) {
    assert.match(
      html,
      new RegExp(`<i class="ph ph-[^"]+"></i> ${label}\\s*</a>`),
      `missing icon nav link for ${label}`,
    );
  }
});

test('settings nav links align their icon and label with a token gap', () => {
  const rule = ruleBody(readFileSync(SIDEBAR, 'utf8'), '.settings-nav a');
  assert.match(rule, /display:\s*flex\s*;/, 'nav link must be a flex row');
  assert.match(rule, /align-items:\s*center\s*;/, 'icon and label share a centre line');
  assert.match(rule, /gap:\s*var\(--space-sm\)\s*;/, 'icon/label gap comes from the --space-sm token');
});

test('the fix preserves the existing nav link geometry and ink', () => {
  const rule = ruleBody(readFileSync(SIDEBAR, 'utf8'), '.settings-nav a');
  assert.match(rule, /padding:\s*8px 12px\s*;/);
  assert.match(rule, /border-radius:\s*var\(--sq-sm\)\s*;/);
  assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/);
  assert.match(rule, /margin-bottom:\s*2px\s*;/);
  const vars = readFileSync(VARS, 'utf8');
  assert.match(vars, /--space-sm:\s*var\(--space-2\)\s*;/);
  assert.match(vars, /--space-2:\s*8px\s*;/);
});
