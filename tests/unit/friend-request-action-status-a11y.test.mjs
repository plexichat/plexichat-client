// Accessibility regression (WCAG 4.1.3 Status Messages): the async
// friend-request actions (send/accept/decline/block/...) reported their result
// only through a visual toast. Screen-reader users had no dedicated status
// message from the action, so a sighted user saw "Friend request sent!" while
// assistive tech got no result announcement. The shared action-status node is
// now a polite, atomic role=status region whose text is set at every result
// handler. Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  friendActionStatusMessage,
  syncFriendActionStatus,
  getFriendActionStatusNode,
  announceFriendActionResult,
} from '../../src/js/friends/actions/action-status.js';

const ACTION_FILES = ['requests.js', 'friendship.js', 'blocking.js'];

function stubNode() {
  const attrs = Object.create(null);
  return {
    id: '',
    className: '',
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

function stubDoc() {
  let created = null;
  return {
    body: { appendChild(node) { created = node; } },
    getElementById(id) { return created && created.id === id ? created : null; },
    createElement() { created = stubNode(); return created; },
  };
}

test('action result messages normalize to plain strings', () => {
  assert.equal(friendActionStatusMessage('Friend request sent!'), 'Friend request sent!');
  assert.equal(friendActionStatusMessage(42), '42');
  assert.equal(friendActionStatusMessage(null), '');
  assert.equal(friendActionStatusMessage(undefined), '');
});

test('sync paints the message and the role/live semantics together', () => {
  const node = stubNode();
  assert.equal(syncFriendActionStatus(node, 'User blocked'), true);
  assert.equal(node.textContent, 'User blocked');
  assert.equal(node.getAttribute('role'), 'status');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(syncFriendActionStatus(null, 'ignored'), false);
});

test('identical consecutive results re-announce without cloning the node', () => {
  const node = stubNode();
  syncFriendActionStatus(node, 'Friend request declined');
  const first = node.textContent;
  syncFriendActionStatus(node, 'Friend request declined');
  assert.notEqual(node.textContent, first);
  assert.ok(node.textContent.startsWith('Friend request declined'));
});

test('the shared status node is created once with polite atomic semantics', () => {
  const doc = stubDoc();
  const node = getFriendActionStatusNode(doc);
  assert.equal(node.getAttribute('role'), 'status');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(node.className, 'pcx-sr-only');
  assert.equal(getFriendActionStatusNode(doc), node, 'later calls reuse the same node');
});

test('announcing a result writes to the shared node', () => {
  const doc = stubDoc();
  const previous = globalThis.document;
  globalThis.document = doc;
  try {
    const node = getFriendActionStatusNode(doc);
    assert.equal(announceFriendActionResult('Friend request accepted!'), true);
    assert.equal(node.textContent, 'Friend request accepted!');
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('every friend action result handler announces through the shared node', () => {
  for (const file of ACTION_FILES) {
    const src = readFileSync(
      new URL(`../../src/js/friends/actions/${file}`, import.meta.url),
      'utf8',
    );
    assert.match(
      src,
      /import \{ announceFriendActionResult \} from '\.\/action-status\.js';/,
      `${file} imports the shared announcer`,
    );
    const lines = src.split('\n');
    let toasts = 0;
    let announces = 0;
    lines.forEach((line, index) => {
      if (/window\.showToast\(/.test(line)) {
        toasts += 1;
        assert.match(
          lines[index + 1] || '',
          /announceFriendActionResult\(/,
          `${file}: every toast result is followed by a status announcement`,
        );
      }
      if (/^\s*announceFriendActionResult\(/.test(line)) announces += 1;
    });
    assert.ok(toasts > 0, `${file} has visual result handlers`);
    assert.equal(announces, toasts, `${file}: one announcement per result handler`);
  }
});
