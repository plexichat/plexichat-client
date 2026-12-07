// Accessibility regression: the PlexiScript "Open from PlexiStash" picker is
// opened by a click on a toolbar button in the editor chrome. The hand-built
// overlay is appended to <body>, after that trigger in DOM order, so focus
// stayed on the button and keyboard users could not reach the Stash rows or
// the named Close control without a long Tab tour. The picker now lands focus
// on its Close control on open while still restoring focus to the opener on
// close. Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/plexiscript/project-files.js', import.meta.url),
  'utf8',
);
const TOOLBAR = readFileSync(
  new URL('../../src/js/plexiscript/toolbar.js', import.meta.url),
  'utf8',
);

function block(startPattern, endPattern) {
  const start = SRC.indexOf(startPattern);
  assert.ok(start !== -1, `${startPattern} present`);
  const end = SRC.indexOf(endPattern, start);
  assert.ok(end > start, `${endPattern} bounds ${startPattern}`);
  return SRC.slice(start, end);
}

const PICKER = block('function openStashPicker(items) {', 'function closeStashPicker(');

test('Stash picker is a click-opened hand-built body-appended overlay with a named Close', () => {
  assert.ok(
    TOOLBAR.includes('openStashBtn.addEventListener("click", openFromStash)'),
    'toolbar click opens the Stash picker',
  );
  assert.ok(
    PICKER.includes('document.body.appendChild(panel);'),
    'picker is appended to <body>, after the toolbar trigger in DOM order',
  );
  assert.ok(
    PICKER.includes('closeBtn.setAttribute("aria-label", "Close PlexiStash picker");'),
    'picker exposes a named Close control',
  );
});

test('click-opened Stash picker moves focus into Close on open', () => {
  const focusCall = 'if (closeBtn && typeof closeBtn.focus === "function") closeBtn.focus();';
  assert.ok(PICKER.includes(focusCall), 'picker focuses Close on open');
  const appendAt = PICKER.indexOf('document.body.appendChild(panel);');
  const openerAt = PICKER.indexOf('stashPickerOpener = inside ? priorOpener');
  const focusAt = PICKER.indexOf(focusCall);
  assert.ok(appendAt !== -1 && focusAt > appendAt, 'focus applied after append');
  assert.ok(openerAt !== -1 && focusAt > openerAt,
    'focus applied after the opener is captured so restoration still works');
});

test('close still restores focus to the toolbar opener', () => {
  const CLOSE = block('function closeStashPicker(restoreFocus = false) {', 'function fetchStashFile(item) {');
  assert.ok(CLOSE.includes('previous.focus();'),
    'close still restores focus to the invoking toolbar button');
});
