// Accessibility regression: the federated Join connections panel is opened by
// clicking (or pressing Enter/Space on) the active-Joins header chip. That chip
// lives in the app header, before the body-appended panel in DOM order, so
// focus was left on the trigger and keyboard users could not reach the
// connections list or the Close control without a long Tab tour. The panel now
// lands focus on its named Close control on open while still restoring focus
// to the opener on close. Scalar source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/join.js', import.meta.url),
  'utf8',
);

function block(startPattern, endPattern) {
  const start = SRC.indexOf(startPattern);
  assert.ok(start !== -1, `${startPattern} present`);
  const end = SRC.indexOf(endPattern, start);
  assert.ok(end > start, `${endPattern} bounds ${startPattern}`);
  return SRC.slice(start, end);
}

const CHIP = block('addJoinHeaderIcon() {', 'showJoinPanel() {');
const PANEL = block('showJoinPanel() {', 'showCreateJoinDialog() {');

test('Join panel is a click-opened hand-built modal with a named Close control', () => {
  assert.ok(
    CHIP.includes('const openJoinPanel = () => this.showJoinPanel();'),
    'chip has one shared activation path',
  );
  assert.ok(
    CHIP.includes('icon.addEventListener("click", openJoinPanel)'),
    'pointer click opens the Join panel',
  );
  assert.ok(
    PANEL.includes("panel.className = 'modal Join-panel';"),
    'panel is a hand-built modal (not the shared openModal stack)',
  );
  assert.ok(
    PANEL.includes('document.body.appendChild(panel);'),
    'panel is appended to <body>, after the header trigger in DOM order',
  );
  assert.ok(
    PANEL.includes('aria-label="Close Join connections"'),
    'panel exposes a named Close control',
  );
});

test('click-opened Join panel moves focus into its Close control on open', () => {
  const focusCall = "panel.querySelector('.modal-close')?.focus?.();";
  assert.ok(PANEL.includes(focusCall), 'panel focuses Close on open');
  const appendAt = PANEL.indexOf('document.body.appendChild(panel);');
  const returnAt = PANEL.indexOf('const returnFocus = document.activeElement');
  const focusAt = PANEL.indexOf(focusCall);
  assert.ok(appendAt !== -1 && focusAt > appendAt, 'focus applied after append');
  assert.ok(returnAt !== -1 && focusAt > returnAt,
    'focus applied after the opener is captured so restoration still works');
  assert.ok(PANEL.includes('returnFocus.focus()'),
    'close still restores focus to the header chip opener');
});
