/**
 * Windowed message rendering emits a `.messages-load-more-placeholder` strip
 * holding a `.btn-load-more` control above the loaded window (both
 * message-ui.js and message-renderer.js). Neither class had a CSS rule anywhere
 * in the committed tree, and the global `button { background: none;
 * border: none }` reset left the only path to older messages as bare body copy
 * with no affordance. Give the strip token-backed centred spacing and the
 * control a real themed button surface.
 * Scalar CSS-text + source-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
  path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'features/messages.css'),
  'utf8',
);
const UI = fs.readFileSync(
  fileURLToPath(new URL('../../src/js/modules/messages/message-ui.js', import.meta.url)), 'utf8',
);
const RENDERER = fs.readFileSync(
  fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)), 'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector.trim())) return m[2];
  }
  assert.fail(`expected an exact \`${selector} { ... }\` rule in features/messages.css`);
}

test('both windowed render paths emit the load-more control (non-vacuity)', () => {
  for (const src of [UI, RENDERER]) {
    assert.match(src, /className\s*=\s*"messages-load-more-placeholder"/);
    assert.match(src, /class="btn-load-more"/);
  }
});

test('the load-more strip centres the control with token spacing', () => {
  const rule = ruleBody(CSS, '.messages-load-more-placeholder');
  assert.match(rule, /display:\s*flex\s*;/);
  assert.match(rule, /justify-content:\s*center\s*;/);
  assert.match(rule, /padding:\s*var\(--space-3\)\s+var\(--space-4\)\s*;/);
});

test('the load-more control has a token-backed themed button surface', () => {
  const rule = ruleBody(CSS, '.messages-load-more-placeholder .btn-load-more');
  assert.match(rule, /padding:\s*var\(--space-2\)\s+var\(--space-4\)\s*;/);
  assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/);
  assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/);
  assert.match(rule, /background:\s*var\(--bg-tertiary\)\s*;/);
  assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/);
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/);
});

test('already-fixed message surfaces remain intact', () => {
  assert.match(ruleBody(CSS, '.reply-preview.reply-not-loaded'), /color:\s*var\(--accent\)/);
  assert.match(ruleBody(CSS, '.edit-hint'), /color:\s*var\(--text-muted\)/);
  assert.match(ruleBody(CSS, '.attachment-error'), /overflow-wrap:\s*anywhere/);
});
