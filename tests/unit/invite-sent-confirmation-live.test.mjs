// Accessibility regression (WCAG 4.1.3 Status Messages): the friend-invite
// button's "Invite" -> "Sent!" label swap was a visual-only confirmation.
// The confirmation node is now marked as a polite, atomic live region so the
// result is announced. Plain node stub, scalar/attribute assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { markInviteConfirmationLive } from '../../src/js/modules/servers/parts/invite-sent-live.js';

function stubNode() {
  const attrs = Object.create(null);
  return {
    textContent: 'Invite',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('invite confirmation node gets polite atomic live semantics', () => {
  const node = stubNode();
  assert.equal(markInviteConfirmationLive(node), true);
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(markInviteConfirmationLive(null), false, 'null node is ignored');
});

test('the label swap reads as an announced status on the same node', () => {
  const node = stubNode();
  markInviteConfirmationLive(node);
  node.textContent = 'Sent!';
  assert.equal(node.textContent, 'Sent!');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
});

test('the visual swap is wired through the live marker before the swap', () => {
  const src = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-membership.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /import \{ markInviteConfirmationLive \} from '\.\/invite-sent-live\.js';/);
  assert.match(src, /markInviteConfirmationLive\(inviteBtn\);/);
  assert.match(src, /textContent = 'Sent!'/);
  const mark = src.indexOf('markInviteConfirmationLive(inviteBtn);');
  const swap = src.indexOf("textContent = 'Sent!'");
  assert.ok(mark !== -1 && swap !== -1 && mark < swap, 'live semantics applied before the label swap');
});
