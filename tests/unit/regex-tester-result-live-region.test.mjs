/**
 * A11y regression (WCAG 4.1.3 Status Messages): the "Regex Tester (re2)" dialog
 * wrote its outcome into #regex-test-status and revealed the result card by
 * toggling .hidden, but neither the card nor the span carried role=status or
 * aria-live. A screen-reader user was never told whether the pattern matched,
 * found no match, or was invalid. The result card is now a polite atomic live
 * region and its stale copy is cleared on every open.
 *
 * Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url),
  'utf8',
);

function testerModal() {
  const m = SRC.match(/modal\.innerHTML = `[^`]*<h2>Regex Tester \(re2\)<\/h2>[^`]*`/);
  assert.ok(m, 'expected the Regex Tester modal template');
  return m[0];
}

function resultCardTag() {
  const modal = testerModal();
  const i = modal.indexOf('<div id="regex-test-result"');
  assert.notEqual(i, -1, 'expected the regex result card');
  return modal.slice(i, modal.indexOf('>', i) + 1);
}

test('regex tester result card exposes polite atomic status semantics', () => {
  const tag = resultCardTag();
  assert.match(tag, /role="status"/, 'card carries status semantics');
  assert.match(tag, /aria-live="polite"/, 'outcome is announced politely');
  assert.match(tag, /aria-atomic="true"/, 'status plus matched text are announced together');
});

test('the outcome span is inside the live region, not a sibling', () => {
  const modal = testerModal();
  const cardStart = modal.indexOf('<div id="regex-test-result"');
  const cardEnd = modal.indexOf('>', cardStart);
  const span = modal.indexOf('<span id="regex-test-status">');
  assert.ok(cardStart !== -1 && span !== -1, 'card and outcome span must exist');
  assert.ok(cardEnd < span, 'outcome span must follow the card open tag');
  assert.ok(!modal.slice(cardEnd + 1, span).includes('</div>'),
    'outcome span must not be outside the live region');
});

test('every testRegex outcome writes into the announced region', () => {
  for (const text of ['MATCH FOUND', 'NO MATCH', 'INVALID REGEX']) {
    assert.ok(SRC.includes(`statusSpan.textContent = '${text}'`),
      `${text} must be written to the announced status span`);
  }
});

test('the card is revealed before its text changes', () => {
  const reveal = SRC.indexOf("resultDiv.classList.remove('hidden')");
  const firstWrite = SRC.indexOf("statusSpan.textContent = 'MATCH FOUND'");
  assert.ok(reveal !== -1 && firstWrite !== -1, 'reveal and outcome write must exist');
  assert.ok(reveal < firstWrite, 'the live region must be in the tree before its text changes');
});

test('a reopened tester clears stale outcome text', () => {
  for (const id of ['regex-test-status', 'regex-test-match']) {
    assert.ok(SRC.includes(`document.getElementById('${id}').textContent = '';`),
      `${id} must be cleared when the tester opens so old copy is not re-announced`);
  }
});
