/**
 * A11y regression: decorative Phosphor icon-font glyphs (<i class="ph ph-...">)
 * inside already-named buttons must be hidden from assistive technology. This
 * is the icon-font counterpart of decorative-svg-aria-hidden.test.mjs. Scalar
 * source/attribute assertions only -- no happy-dom DOM construction or deep
 * diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function src(rel) {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

function buttonById(text, id) {
  const m = text.indexOf(`id="${id}"`);
  assert.notEqual(m, -1, `button #${id} not found in source`);
  const s = text.lastIndexOf('<button', m);
  assert.notEqual(s, -1, `no opening <button before #${id}`);
  const e = text.indexOf('</button>', m);
  assert.notEqual(e, -1, `unterminated button #${id}`);
  return text.slice(s, e + '</button>'.length);
}

function assertDecorativeGlyph(tag, glyph, label) {
  assert.match(
    tag,
    new RegExp(`<i class="ph ${glyph}" aria-hidden="true">`),
    `${label}: decorative glyph must be aria-hidden`,
  );
  assert.match(tag, /aria-label="[^"]+"/, `${label}: accessible name must remain`);
  assert.equal(count(tag, 'aria-hidden'), 1, `${label}: exactly one aria-hidden attribute`);
}

test('threads pane header: decorative Phosphor glyphs are aria-hidden', () => {
  const text = src('src/js/features/thread.js');
  const create = buttonById(text, 'threads-create-btn');
  const close = buttonById(text, 'threads-close-btn');
  assertDecorativeGlyph(create, 'ph-plus', 'New thread button');
  assertDecorativeGlyph(close, 'ph-x', 'Close button');
  assert.equal(count(text, 'aria-hidden="true"'), 2, 'only the two decorative glyphs are hidden');
});

test('informative standalone Phosphor glyph stays exposed to assistive tech', () => {
  const text = src('src/js/whiteboard.js');
  const m = text.indexOf('<i class="ph ph-warning-circle"></i>');
  assert.notEqual(m, -1, 'capability-error warning glyph not found');
  const tag = text.slice(m, text.indexOf('>', m) + 1);
  assert.doesNotMatch(tag, /aria-hidden/, 'informative warning glyph must not be aria-hidden');
});
