import test from 'node:test';
import assert from 'node:assert/strict';

// Regression: the PlexiSum shortcut-help binding is registered as 'Shift+/'
// and the generated ribbon bindings as 'Alt+Shift+1'..'9', but a real US-layout
// keydown for Shift+/ reports key '?' (and Alt+Shift+1 reports '!').
// comboFromEvent kept the shifted face verbatim, so the event combo
// ('Shift+?') never equalled the registered binding ('Shift+/') and the help
// chord listed in the overlay was unreachable. Scalar assertions only.

const { comboFromEvent, createShortcutRegistry, normalizeCombo } = await import(
  '../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js',
);

function evt(init) {
  return { preventDefault() {}, ...init };
}

test('real shifted-face events canonicalise to the registered bindings', () => {
  assert.equal(comboFromEvent({ key: '?', shiftKey: true }), 'Shift+/');
  assert.equal(comboFromEvent({ key: '?', shiftKey: true, code: 'Slash' }), 'Shift+/');
  // Layouts that yield '?' without Shift still mean the help chord.
  assert.equal(comboFromEvent({ key: '?' }), 'Shift+/');
  // Legacy/synthetic form the existing registry test uses.
  assert.equal(comboFromEvent({ key: '/', shiftKey: true }), 'Shift+/');
  assert.equal(comboFromEvent({ key: '!', altKey: true, shiftKey: true }), 'Alt+Shift+1');
  assert.equal(comboFromEvent({ key: 'E', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+E');
});

test('combo spellings of the help chord share one canonical form', () => {
  assert.equal(normalizeCombo('Shift+/'), 'Shift+/');
  assert.equal(normalizeCombo('Shift+?'), 'Shift+/');
  assert.equal(normalizeCombo('?'), 'Shift+/');
  assert.equal(normalizeCombo('Alt+Shift+!'), 'Alt+Shift+1');
});

test('registry dispatches the help chord on a real ? keydown and ribbon digits', () => {
  const registry = createShortcutRegistry();
  let helpCalls = 0;
  let ribbonCalls = 0;
  registry.register({
    id: 'help', combo: 'Shift+/', label: 'Keyboard shortcuts', allowInInput: true,
    handler: () => { helpCalls += 1; },
  });
  registry.register({
    id: 'ribbon-0', combo: 'Alt+Shift+1', label: 'First ribbon button',
    handler: () => { ribbonCalls += 1; },
  });

  const help = registry.handleKey(evt({ key: '?', shiftKey: true, target: { tagName: 'INPUT' } }));
  assert.equal(help?.id, 'help');
  assert.equal(helpCalls, 1);

  const ribbon = registry.handleKey(evt({ key: '!', altKey: true, shiftKey: true }));
  assert.equal(ribbon?.id, 'ribbon-0');
  assert.equal(ribbonCalls, 1);

  // Unshifted '/' is typing, not help: it must not fire the help chord.
  assert.equal(registry.handleKey(evt({ key: '/', shiftKey: false })), null);
  assert.equal(helpCalls, 1);
});
