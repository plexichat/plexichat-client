/**
 * Artifact-editor state ink contrast guard - scalar source-text assertions.
 *
 * src/js/artifact-editor.js paints the status/live badges with `.dirty`,
 * `.saved`, `.active` and reveals `.artifact-editor-conflict` on a 409. The
 * state inks in features/artifact-editor.css were bare hex literals that only
 * clear AA on a dark surface; on the light theme's --bg-tertiary chip they
 * drop to ~1.3-1.8:1 and ignore the active theme. All four states now bind to
 * existing design tokens. No DOM, no happy-dom, no deep diff -- just text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/features/artifact-editor.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/artifact-editor.js');
const vars = read('../../src/css/base/variables.css');

/** All declaration blocks that apply to one exact selector (comments gone). */
function blocksFor(selector) {
  const blocks = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector.trim())) blocks.push(m[2]);
  }
  return blocks;
}

const STATES = [
  ['.artifact-editor-status.dirty', '--warning'],
  ['.artifact-editor-status.saved', '--success'],
  ['.artifact-editor-live.active', '--accent-ink'],
  ['.artifact-editor-conflict', '--warning'],
];

test('editor JS really paints the four bare-ink states (non-vacuity)', () => {
  assert.match(js, /className = "artifact-editor-status dirty"/, 'dirty state painted');
  assert.match(js, /className = "artifact-editor-status saved"/, 'saved state painted');
  assert.match(js, /className = "artifact-editor-live active"/, 'live state painted');
  assert.match(js, /class="artifact-editor-conflict hidden"/, 'conflict bar mounted');
});

test('committed CSS still holds the bare low-contrast inks (non-vacuity)', () => {
  assert.match(cssRaw, /color:\s*#ffd166\s*;/, 'bare amber ink present');
  assert.match(cssRaw, /color:\s*#29d99b\s*;/, 'bare green ink present');
  assert.match(cssRaw, /color:\s*#36c5ff\s*;/, 'bare cyan ink present');
});

test('every state ink is bound to an existing design token', () => {
  for (const [selector, token] of STATES) {
    const blocks = blocksFor(selector);
    assert.ok(blocks.length >= 1, `missing rule: ${selector}`);
    const override = blocks[blocks.length - 1];
    assert.match(
      override,
      new RegExp(`color:\\s*var\\(${token}\\)\\s*;`),
      `${selector} must use ${token}`,
    );
    assert.match(vars, new RegExp(`${token}\\s*:`), `${token} must exist`);
  }
});

test('the effective state ink stays theme-aware after the duplicate-selector merge', () => {
  for (const [selector] of STATES) {
    const blocks = blocksFor(selector);
    const rule = blocks[blocks.length - 1];
    const colors = [...rule.matchAll(/(?<![-\w])color:\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.ok(colors.length >= 1, `${selector} still declares an ink`);
    const effective = colors[colors.length - 1];
    assert.doesNotMatch(
      effective,
      /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\b(green|yellow|red|cyan)\b/i,
      `${selector} effective ink must stay theme-aware`,
    );
  }
});

test('existing artifact-editor surfaces remain intact', () => {
  for (const selector of [
    '.artifact-editor-modal',
    '.artifact-editor-header',
    '.artifact-editor-toolbar',
    '.artifact-editor-status',
    '.artifact-editor-live',
    '.artifact-editor-conflict-msg',
    '.artifact-editor-body',
  ]) {
    assert.ok(blocksFor(selector).length >= 1, `${selector} rule preserved`);
  }
  assert.ok(blocksFor('.artifact-editor-status.readonly').length >= 1,
    'readonly state rule preserved');
  assert.ok(blocksFor('.artifact-editor-body .cm-editor.cm-focused').length >= 1,
    'focus-ring rule preserved');
});
