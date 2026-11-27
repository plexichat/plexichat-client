// Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
// Messages): the PlexiBoard operation-history "N/M" counter was a retained
// span repainted with a bare textContent assignment on every undo/redo/jump,
// with no role, no accessible name and no live region. The sync helper now
// paints text, name and live semantics from one normalized pair on both the
// creation and the update path. Scalar/attribute assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeHistoryCount,
  historyStep,
  historyCountText,
  historyCountLabel,
  syncHistoryCount,
} from '../../src/js/suite/apps/plexiboard/history-count-aria.js';

const PANEL_SRC = new URL('../../src/js/suite/apps/plexiboard/operation-panel.js', import.meta.url);

function stubCounter() {
  const attrs = Object.create(null);
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('history count normalizes untrusted scalars', () => {
  assert.equal(normalizeHistoryCount(12), 12);
  assert.equal(normalizeHistoryCount('7'), 7);
  assert.equal(normalizeHistoryCount(-3), 0);
  assert.equal(normalizeHistoryCount('nope'), 0);
  assert.equal(normalizeHistoryCount(2.9), 2);
  assert.equal(normalizeHistoryCount(Infinity), 0);
  assert.equal(historyStep(-1), 1);
  assert.equal(historyStep(0), 1);
  assert.equal(historyStep('2'), 3);
});

test('painted text keeps the existing N/M glyphs', () => {
  assert.equal(historyCountText(-1, 0), '1/0');
  assert.equal(historyCountText(0, 2), '1/2');
  assert.equal(historyCountText(1, 2), '2/2');
  assert.equal(historyCountText('oops', 'nope'), '1/0');
});

test('accessible name explains the counter', () => {
  assert.equal(historyCountLabel(-1, 0), 'No operations recorded');
  assert.equal(historyCountLabel(0, 2), 'Operation 1 of 2');
  assert.equal(historyCountLabel(1, 2), 'Operation 2 of 2');
});

test('sync paints text, name and status semantics together', () => {
  const counter = stubCounter();
  assert.equal(syncHistoryCount(counter, 1, 2), true);
  assert.equal(counter.textContent, '2/2');
  assert.equal(counter.getAttribute('aria-label'), 'Operation 2 of 2');
  assert.equal(counter.getAttribute('role'), 'status');
  assert.equal(counter.getAttribute('aria-live'), 'polite');
  assert.equal(counter.getAttribute('aria-atomic'), 'true');
  assert.equal(syncHistoryCount(null, 1, 2), false);
});

test('both creation and update paths route through the sync helper', () => {
  const src = readFileSync(PANEL_SRC, 'utf8');
  assert.match(src, /import \{ syncHistoryCount \} from ['"]\.\/history-count-aria\.js['"]/);
  const renderStart = src.indexOf('export function renderHistoryPanel(');
  assert.ok(renderStart >= 0, 'renderHistoryPanel must exist');
  const updateStart = src.indexOf('export function updateHistoryPanel(', renderStart);
  assert.ok(updateStart > renderStart, 'updateHistoryPanel must follow render');
  const shortcutsStart = src.indexOf('export function attachHistoryShortcuts(', updateStart);
  assert.ok(shortcutsStart > updateStart, 'attachHistoryShortcuts must follow update');
  const renderBody = src.slice(renderStart, updateStart);
  const updateBody = src.slice(updateStart, shortcutsStart);
  assert.match(renderBody, /syncHistoryCount\(count, log\?\.cursor \?\? -1, log\?\.entries\?\.length \?\? 0\)/);
  assert.match(updateBody, /syncHistoryCount\(count, log\.cursor, log\.entries\.length\)/);
  assert.doesNotMatch(renderBody, /count\.textContent\s*=/, 'creation path must not paint text unsynced');
  assert.doesNotMatch(updateBody, /count\.textContent\s*=/, 'update path must not paint text unsynced');
});
