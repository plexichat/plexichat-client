import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { toAriaKeyShortcuts } from '../../src/js/ui/shortcut-aria.js';

// Regression: palette options painted a "Ctrl/Cmd+K" span but marked it
// aria-hidden and never exposed an aria-keyshortcuts value. Assistive tech
// announced only the command label, so the keyboard alternative was purely
// visual. Scalar/attribute assertions only: no happy-dom, no DOM deep-diff.

test('single-modifier hints normalise to ARIA key names', () => {
  assert.equal(toAriaKeyShortcuts('Ctrl+K'), 'Control+K');
  assert.equal(toAriaKeyShortcuts('Cmd+K'), 'Meta+K');
  assert.equal(toAriaKeyShortcuts('Ctrl+Shift+P'), 'Control+Shift+P');
});

test('combined Ctrl/Cmd hints expose both chords', () => {
  assert.equal(toAriaKeyShortcuts('Ctrl/Cmd+K'), 'Control+K Meta+K');
  assert.equal(toAriaKeyShortcuts('Ctrl / Cmd+S'), 'Control+S Meta+S');
});

test('bare keys and empty hints stay scalar and safe', () => {
  assert.equal(toAriaKeyShortcuts('V'), 'V');
  assert.equal(toAriaKeyShortcuts('Esc'), 'Escape');
  assert.equal(toAriaKeyShortcuts(''), '');
  assert.equal(toAriaKeyShortcuts(null), '');
});

test('command option pairs the hidden shortcut glyph with aria-keyshortcuts', () => {
  const source = fs.readFileSync(
    new URL('../../src/js/ui/command-palette.js', import.meta.url), 'utf8',
  );
  const block = source.match(/if \(command\.shortcut\) \{[\s\S]*?\n\s*\}/);
  assert.equal(Boolean(block), true, 'shortcut hint block exists');
  assert.equal(/aria-hidden[\s\S]*true/.test(block[0]), true, 'glyph stays decorative');
  assert.equal(/setAttribute\(['"]aria-keyshortcuts['"]/.test(block[0]), true,
    'option advertises the shortcut semantically');
  assert.equal(/toAriaKeyShortcuts\(command\.shortcut\)/.test(block[0]), true,
    'the semantic value is derived from the displayed hint');
});
