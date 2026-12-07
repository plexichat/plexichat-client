/**
 * Contrast guard for the artifact-settings field labels.
 *
 * The five PlexiSuite settings sections (Scribe, Script, Board, Sum, Stash)
 * stack a block `<label>` above a full-width select via one shared CSS rule.
 * That rule pinned the label ink to a hard-coded `#9ca3af`: on the light
 * theme's white `.settings-card` (--bg-secondary: oklch(100% 0 0)) that grey
 * is only 2.54:1 -- well below the 4.5:1 AA floor for 13px text. Every other
 * muted ink in settings.css uses `var(--text-muted)`, which is themed for both
 * light (7.46:1) and dark (6.82:1) cards. Use the token so the labels stay
 * legible in every theme. Geometry and all other control styling are kept.
 *
 * Scalar CSS/markup/attribute assertions only -- no happy-dom DOM construction
 * or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);
const VARS_URL = new URL('../../src/css/base/variables.css', import.meta.url);

const SECTIONS = ['plexiscribe', 'plexiscript', 'whiteboard', 'plexisum', 'plexistash'];
const plainCss = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** First rule whose selector contains `anchor`: prelude + block as scalars. */
function ruleFor(anchor) {
  const at = plainCss.indexOf(anchor);
  assert.notEqual(at, -1, `missing CSS rule anchored at ${anchor}`);
  const open = plainCss.indexOf('{', at);
  const close = plainCss.indexOf('}', open);
  assert.ok(open > -1 && close > open, `unbalanced CSS block for ${anchor}`);
  return {
    prelude: plainCss.slice(plainCss.lastIndexOf('}', open) + 1, open),
    block: plainCss.slice(open + 1, close),
  };
}

const labelRule = ruleFor('#plexiscribe-section .setting-field label');

test('artifact sections really render labels inside setting-field wrappers', () => {
  const html = readFileSync(HTML_URL, 'utf8');
  for (const section of SECTIONS) {
    const start = html.indexOf(`<section id="${section}-section"`);
    assert.notEqual(start, -1, `${section} settings section missing from settings.html`);
    const end = html.indexOf('</section>', start);
    assert.ok(end > start, `${section} section is not closed`);
    const markup = html.slice(start, end);
    assert.match(markup, /class="setting-field"/, `${section} must use setting-field wrappers`);
    assert.match(markup, /<label\b/, `${section} must render a field label`);
  }
});

test('shared label rule still covers every artifact section and stays block-level', () => {
  for (const section of SECTIONS) {
    assert.match(
      labelRule.prelude,
      new RegExp(`#${section}-section\\s+\\.setting-field\\s+label\\b`),
      `${section} label must be covered by the shared rule`,
    );
  }
  assert.match(labelRule.block, /display:\s*block\s*;/, 'labels must stay block-level');
  assert.match(labelRule.block, /font-size:\s*0\.8125rem\s*;/, 'label sizing must stay');
});

test('artifact labels use themed muted ink, not a fixed grey', () => {
  assert.match(
    labelRule.block,
    /color:\s*var\(--text-muted\)\s*;/,
    'label ink must follow the theme token',
  );
  assert.doesNotMatch(
    labelRule.block,
    /#9ca3af/,
    'the hard-coded grey fails AA on the light-theme white settings card',
  );
});

test('the muted token exists in both light and dark themes', () => {
  const vars = readFileSync(VARS_URL, 'utf8');
  const lightAt = vars.indexOf('[data-theme="light"]');
  assert.notEqual(lightAt, -1, 'light theme block missing');
  assert.match(vars.slice(0, lightAt), /--text-muted:/, 'base/dark theme must declare --text-muted');
  const lightBlockEnd = vars.indexOf('}', lightAt);
  assert.match(vars.slice(lightAt, lightBlockEnd), /--text-muted:/, 'light theme must declare --text-muted');
});
