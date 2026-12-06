/**
 * Editor title glyph ink contrast guard - scalar source-text assertions.
 *
 * Both artifact editors mount a Phosphor `<i class="ph ...">` glyph in their
 * modal title. Their CSS painted it with `color: var(--accent)` -- the pale
 * OKLCH *fill* token (~78% lightness). On the light theme's --bg-secondary
 * header that lands around 2-3:1, below the WCAG 1.4.11 3:1 non-text floor.
 * `--accent-ink` is the theme-aware ink alias (var(--accent) on dark themes,
 * deepened via color-mix on light), already used by the whiteboard glyph.
 * No DOM, no happy-dom, no deep diff -- only attribute reads of source text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const TOKENS = read('../../src/css/base/variables.css');

const EDITORS = [
  {
    css: '../../src/css/features/plexiscribe.css',
    js: '../../src/js/plexiscribe/modal-ui.js',
    selector: '.plexiscribe-title-wrap i',
    mount: /'<div class="plexiscribe-title-wrap">'/,
  },
  {
    css: '../../src/css/features/artifact-editor.css',
    js: '../../src/js/artifact-editor.js',
    selector: '.artifact-editor-title-wrap i',
    mount: /class="artifact-editor-title-wrap"/,
  },
];

function ruleBody(raw, selector) {
  const css = stripComments(raw);
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)[ \\t]*${escaped}[ \\t]*\\{([^{}]*)\\}`, 'g');
  const bodies = [...css.matchAll(re)].map((m) => m[1]);
  assert.ok(bodies.length >= 1, `missing CSS rule: ${selector}`);
  return bodies[bodies.length - 1];
}

function declaredValue(body, prop) {
  const re = new RegExp(`(?:^|[;{])\\s*${prop}\\s*:\\s*([^;]+);`, 'g');
  const values = [...body.matchAll(re)].map((m) => m[1].trim());
  assert.ok(values.length >= 1, `no ${prop} declaration in rule`);
  return values[values.length - 1];
}

for (const editor of EDITORS) {
  test(`${editor.selector} paints ink with theme-aware --accent-ink`, () => {
    const ink = declaredValue(ruleBody(read(editor.css), editor.selector), 'color');
    assert.equal(ink, 'var(--accent-ink)', `${editor.selector} must use --accent-ink`);
    assert.doesNotMatch(ink, /var\(--accent\)/, 'bare pale fill token still used as ink');
  });

  test(`${editor.selector} glyph really mounted (non-vacuity)`, () => {
    const js = read(editor.js);
    assert.match(js, editor.mount, 'title wrapper not emitted by JS');
    assert.match(js, /<i class="ph /, 'Phosphor glyph not mounted in title');
  });
}

test('--accent-ink stays theme-aware across the OKLCH theme blocks', () => {
  assert.match(TOKENS, /--accent-ink:\s*var\(--accent\)\s*;/, 'root/dark ink alias missing');
  assert.match(TOKENS, /--accent-ink:\s*color-mix\(in oklch, var\(--accent\), black 45%\)\s*;/,
    'light-theme deepened ink missing');
});
