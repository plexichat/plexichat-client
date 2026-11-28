// A11Y regression (WCAG 4.1.3 Status Messages): the retained members header is
// an aria-live="polite" region repainted on every roster render. Presence and
// live-update frames often carry an unchanged total, and rewriting the same
// "Members — N" string makes screen readers re-announce identical text. The
// sync helper now dedupes by last-announced text and clears then sets the region
// only when the message changes. Plain stubs, scalar/attribute assertions only
// -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncMembersHeaderCount } from '../../src/js/members-header-count-aria.js';

function countingHeader() {
  const attrs = Object.create(null);
  let text = '';
  let writes = 0;
  return {
    get textContent() { return text; },
    set textContent(v) { text = String(v); writes += 1; },
    get writeCount() { return writes; },
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('distinct counts announce; identical repeats do not rewrite the live region', () => {
  const header = countingHeader();

  assert.equal(syncMembersHeaderCount(header, 4), true);
  assert.equal(header.textContent, 'Members — 4');
  const first = header.writeCount;
  assert.ok(first >= 2, 'first announce clears then sets the text');
  assert.equal(header.getAttribute('aria-live'), 'polite');
  assert.equal(header.getAttribute('aria-atomic'), 'true');
  assert.equal(header.getAttribute('aria-label'), 'Members — 4');

  // Repeated presence/live renders with the same total must stay silent.
  syncMembersHeaderCount(header, 4);
  assert.equal(header.writeCount, first, 'repeated count does not re-announce');
  syncMembersHeaderCount(header, '4');
  assert.equal(header.writeCount, first, 'same normalized value is still a repeat');
  assert.equal(header.textContent, 'Members — 4');

  // A genuinely distinct count clears then sets once more.
  syncMembersHeaderCount(header, 5);
  assert.equal(header.textContent, 'Members — 5');
  assert.equal(header.writeCount, first + 2, 'distinct message announces');
  const afterChange = header.writeCount;

  // Repeating the new message is silent again.
  syncMembersHeaderCount(header, 5);
  assert.equal(header.writeCount, afterChange, 'new message repeats do not re-announce');

  // A previously announced count is still a fresh message when it returns.
  syncMembersHeaderCount(header, 4);
  assert.equal(header.writeCount, afterChange + 2);
  assert.equal(header.textContent, 'Members — 4');
});

test('dedupe state is per retained header, not a module-global message', () => {
  const first = countingHeader();
  const second = countingHeader();
  assert.equal(syncMembersHeaderCount(first, 7), true);
  assert.equal(syncMembersHeaderCount(second, 7), true);
  assert.equal(first.textContent, 'Members — 7');
  assert.equal(second.textContent, 'Members — 7');
  assert.equal(second.writeCount, 2, 'a fresh header announces its own message');
  assert.equal(syncMembersHeaderCount(second, 7), true);
  assert.equal(second.writeCount, 2, 'its repeats stay silent');
});
