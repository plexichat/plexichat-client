/**
 * Artifact-editor active-line state guard - scalar source-text assertions.
 *
 * buildExtensions() in src/js/artifact-editor.js enables highlightActiveLine().
 * CodeMirror paints the emitted `.cm-activeLine` class with hard-coded hex
 * washes (#cceeff44 / #99eeff33) tuned to its own light/dark presets, and the
 * committed tree carried no CSS rule for that state at all. The editor now
 * scopes a token-backed rule to the state class. No DOM, no happy-dom, no deep
 * diff -- plain source text and attributes only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Remove every `@media (forced-colors: active)` block (brace-balanced). */
function withoutForcedColors(source) {
  let out = source;
  const marker = '@media (forced-colors: active)';
  let at;
  while ((at = out.indexOf(marker)) !== -1) {
    const open = out.indexOf('{', at);
    let depth = 0;
    let close = -1;
    for (let i = open; i < out.length; i += 1) {
      if (out[i] === '{') depth += 1;
      else if (out[i] === '}') {
        depth -= 1;
        if (depth === 0) { close = i; break; }
      }
    }
    assert.notEqual(close, -1, 'unbalanced forced-colors media block');
    out = out.slice(0, at) + out.slice(close + 1);
  }
  return out;
}

const cssRaw = read('../../src/css/features/artifact-editor.css');
const css = withoutForcedColors(cssRaw.replace(/\/\*[\s\S]*?\*\//g, ''));
const js = read('../../src/js/artifact-editor.js');
const vars = read('../../src/css/base/variables.css');

/** All declaration blocks applied to one exact selector (comments gone). */
function blocksFor(selector) {
  const blocks = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector.trim())) blocks.push(m[2]);
  }
  return blocks;
}

test('editor JS really enables the active-line state (non-vacuity)', () => {
  assert.match(js, /highlightActiveLine\(\)/, 'highlightActiveLine() enabled');
  assert.match(js, /highlightActiveLineGutter\(\)/, 'gutter counterpart enabled');
});

test('emitted active-line state has one scoped, token-backed rule', () => {
  const blocks = blocksFor('.artifact-editor-body .cm-activeLine');
  assert.equal(blocks.length, 1, 'exactly one scoped active-line rule');
  assert.match(blocks[0], /background:\s*var\(--surface-selected\)\s*;/,
    'active-line wash uses the theme-aware token');
});

test('active-line rule introduces no bare colour literals', () => {
  const block = blocksFor('.artifact-editor-body .cm-activeLine')[0];
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
    'override stays theme-aware');
  assert.match(vars, /--surface-selected\s*:/, 'design token exists in variables.css');
});

test('ZA226 state ink and existing editor surfaces remain intact', () => {
  for (const [selector, token] of [
    ['.artifact-editor-status.dirty', '--warning'],
    ['.artifact-editor-status.saved', '--success'],
    ['.artifact-editor-live.active', '--accent-ink'],
    ['.artifact-editor-conflict', '--warning'],
  ]) {
    const blocks = blocksFor(selector);
    assert.ok(blocks.length >= 1, `preserved: ${selector}`);
    assert.match(blocks[blocks.length - 1], new RegExp(`color:\\s*var\\(${token}\\)`),
      `${selector} still token-bound`);
  }
  for (const selector of [
    '.artifact-editor-body .cm-editor.cm-focused',
    '.artifact-editor-status.readonly',
    '.artifact-editor-conflict-msg',
    '.artifact-editor-toolbar',
  ]) {
    assert.ok(blocksFor(selector).length >= 1, `preserved: ${selector}`);
  }
});
