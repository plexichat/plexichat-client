/**
 * WCAG 1.1.1 regression for the avatar presence dot in message rows.
 *
 * The dot is the only presence cue in a message row: it is an otherwise empty
 * <span> whose state is carried by colour (and a CSS shape cue for sighted
 * low-vision users). Assistive tech announced nothing at all. Give the
 * non-text cue a text alternative via role=img + a derived aria-label.
 *
 * Scalar source-contract assertions only. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(
  new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
  'utf8',
);

test('presence dot label helper maps every allowlisted class to a readable state', () => {
  assert.match(SOURCE, /function presenceDotLabel\(status\) \{/);
  assert.match(SOURCE, /case "online": return "Online";/);
  assert.match(SOURCE, /case "idle": return "Away";/);
  assert.match(SOURCE, /case "dnd": return "Busy";/);
  assert.match(SOURCE, /default: return "Offline";/);
});

test('all three message presence dots expose role=img and a derived aria-label', () => {
  const dotLines = SOURCE.split('\n').filter((l) => l.includes('class="presence-dot'));
  assert.equal(dotLines.length, 3, 'artifact, normal and tombstone avatar dots must all be covered');
  for (const line of dotLines) {
    assert.match(line, /role="img"/, `dot must be exposed as an image: ${line}`);
    assert.match(line, /aria-label="\$\{escapeAttribute\(presenceDotLabel\(/,
      `dot must have a derived accessible name: ${line}`);
  }
});

test('no message presence dot is rendered as an unnamed span', () => {
  const unnamed = SOURCE.split('\n').filter(
    (l) => l.includes('class="presence-dot') && (!l.includes('aria-label') || !l.includes('role="img"')),
  );
  assert.equal(unnamed.length, 0, `unnamed dots: ${unnamed.length}`);
});
