import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

// The code editor implements Ctrl/Cmd+S -> manualSave() in onKeydown, but the
// Save button surfaced no hint about it. A keyboard/screen-reader user had no
// way to discover the shortcut because the button carried neither a tooltip
// nor an aria-keyshortcuts attribute. This test is deliberately scalar: it
// asserts only booleans/strings, never diffs happy-dom DOM objects.

test('code editor implements Ctrl/Cmd+S to save', () => {
  const onKeydown = editor.slice(editor.indexOf('function onKeydown(e) {'));
  assert.equal(/\(e\.ctrlKey \|\| e\.metaKey\) && e\.key === "s"/.test(onKeydown), true);
  assert.equal(/manualSave\(\)/.test(onKeydown), true);
});

test('Save button advertises the Ctrl/Cmd+S shortcut via aria-keyshortcuts', () => {
  const match = editor.match(/<button id="\$\{MODAL_ID\}-save"[^>]*>/);
  assert.equal(match !== null, true, 'Save button markup present');
  assert.equal(/aria-keyshortcuts="Control\+S Meta\+S"/.test(match[0]), true);
});
