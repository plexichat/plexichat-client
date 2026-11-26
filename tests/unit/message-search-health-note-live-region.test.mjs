/**
 * UX-ZA10 regression: opening the message Search modal performs an async
 * PlexiAPI.getSearchHealth() round-trip. When the backend reports degraded
 * (or low-resource) health, the outcome is written inline into
 * #search-health-note via textContent. That note shipped as a plain
 * <div class="search-health-note hidden"> with no role and no aria-live, so
 * assistive technology never learned the search backend was degraded. The
 * node now carries polite status semantics. Scalar / attribute assertions on
 * raw source bytes only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/messages/message-ui.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}

function healthNoteTag() {
  const match = source().match(/<div id="search-health-note"[^>]*>/);
  assert.ok(match, 'message-ui.js must ship the #search-health-note element');
  return match[0];
}

test('async search backend health note is a polite live region', () => {
  const tag = healthNoteTag();
  assert.match(tag, /role="status"/, 'inline health note is a status region');
  assert.match(tag, /aria-live="polite"/, 'health note is announced politely');
  assert.doesNotMatch(tag, /aria-live="off"/, 'the region is not silenced');
});

test('exactly one role and one aria-live on the health note', () => {
  const tag = healthNoteTag();
  assert.equal((tag.match(/\brole\s*=/g) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/g) || []).length, 1, 'exactly one aria-live attribute');
});

test('the announced node receives the async health outcome', () => {
  const code = source();
  assert.ok(
    code.includes('await PlexiAPI.getSearchHealth()'),
    'backend health is loaded asynchronously',
  );
  assert.ok(
    code.includes('note.textContent = "Search backend degraded — results may be limited to recent messages.";'),
    'the degraded status is written inline into the note',
  );
  assert.ok(
    code.includes('note.classList.remove("hidden");'),
    'the note is revealed when the async status arrives',
  );
});
