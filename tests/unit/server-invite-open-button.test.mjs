/**
 * Server-invite embed - "Already Joined" action regression.
 *
 * renderServerInviteEmbed() renders an "Already Joined" button carrying the
 * server id, but its click handler lived in the pre-refactor auto-render path
 * and was dropped when message rendering was consolidated. The button became
 * a dead control: a member clicking it got no reaction at all. The action is
 * now shared by the message list and the bare-invite auto-render path.
 *
 * Stub-object assertions only: no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bindOpenServerButtons } from '../../src/js/modules/messages/server-invite-actions.js';

function stubButton(serverId) {
  const handlers = {};
  return {
    dataset: serverId === undefined ? {} : { serverId },
    handlers,
    addEventListener(type, fn) { handlers[type] = fn; },
  };
}

function stubContainer(buttons) {
  return {
    selector: null,
    querySelectorAll(selector) { this.selector = selector; return buttons; },
  };
}

function clickEvent() {
  const event = {
    stopped: 0,
    stopPropagation() { event.stopped += 1; },
  };
  return event;
}

test('clicking Already Joined opens its server and stops the row click', () => {
  const button = stubButton('srv-1');
  const opened = [];
  const container = stubContainer([button]);
  assert.equal(bindOpenServerButtons(container, (id) => opened.push(id)), 1);
  assert.equal(container.selector, '.open-server-btn');
  const event = clickEvent();
  button.handlers.click(event);
  assert.equal(opened.length, 1);
  assert.equal(opened[0], 'srv-1');
  assert.equal(event.stopped, 1, 'the message row must not also handle the click');
});

test('a button without a server id opens nothing', () => {
  const button = stubButton();
  const opened = [];
  bindOpenServerButtons(stubContainer([button]), (id) => opened.push(id));
  button.handlers.click(clickEvent());
  assert.equal(opened.length, 0);
});

test('re-binding the same button cannot double-open the server', () => {
  const button = stubButton('srv-1');
  const opened = [];
  const container = stubContainer([button]);
  assert.equal(bindOpenServerButtons(container, (id) => opened.push(id)), 1);
  assert.equal(bindOpenServerButtons(container, (id) => opened.push(id)), 0);
  button.handlers.click(clickEvent());
  assert.equal(opened.length, 1, 'one click must open the server exactly once');
});

test('a container without the button binds nothing', () => {
  assert.equal(bindOpenServerButtons(stubContainer([]), () => {}), 0);
  assert.equal(bindOpenServerButtons(null, () => {}), 0);
});

test('both server-invite render paths bind the Already Joined action', () => {
  for (const rel of [
    '../../src/js/messages.js',
    '../../src/js/modules/messages/message-parser.js',
  ]) {
    const src = fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    assert.match(src, /bindOpenServerButtons\(/, `${rel} must bind the Already Joined action`);
    assert.match(src, /window\.selectServer\(serverId\)/, `${rel} must open the server by id`);
  }
});
