// A11y regression (WCAG 4.1.3 Status Messages): the channel-create submit
// handler wrote "No server selected" straight into the plain
// #create-channel-error div with no role and no aria-live, so screen readers
// were never told the async submit failed -- while the sibling validation
// paths in the same handler use flagFieldError (role=alert,
// aria-live=assertive). The form-level failure now mirrors into an
// announcement-only assertive region, populated on error and cleared on
// success/reset. It never adds aria-invalid/aria-describedby (field
// association is a separate contract). Plain DOM stubs + scalar/attribute
// assertions only; no happy-dom DOM deep-diff (scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getCreateChannelAnnouncer,
  announceCreateChannelError,
  clearCreateChannelAnnouncement,
} from '../../src/js/app/create-channel-error-announcer.js';

const SRC = readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8',
);

function stubEl(id) {
  const attrs = new Map();
  const node = {
    id,
    textContent: '',
    parentNode: null,
    children: [],
    getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    setAttribute(n, v) { attrs.set(n, String(v)); },
    removeAttribute(n) { attrs.delete(n); },
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
  };
  return node;
}

function withExistingAnnouncer() {
  const announcer = stubEl('create-channel-error-announcer');
  const error = stubEl('create-channel-error');
  error.parentNode = stubEl('form-group');
  const registry = {
    'create-channel-error-announcer': announcer,
    'create-channel-error': error,
  };
  globalThis.document = {
    getElementById(id) { return registry[id] || null; },
    createElement() { return stubEl(''); },
    body: stubEl('body'),
  };
  return announcer;
}

test('the announcer is an assertive alert region', () => {
  const announcer = withExistingAnnouncer();
  const node = getCreateChannelAnnouncer();
  assert.equal(node, announcer, 'the persistent region is reused');
  assert.equal(node.getAttribute('role'), 'alert', 'announced as an alert');
  assert.equal(node.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
  assert.equal(node.id, 'create-channel-error-announcer');
});

test('the region is created lazily with assertive semantics when absent', () => {
  const error = stubEl('create-channel-error');
  const parent = stubEl('form-group');
  error.parentNode = parent;
  globalThis.document = {
    getElementById(id) { return id === 'create-channel-error' ? error : null; },
    createElement() { return stubEl(''); },
    body: stubEl('body'),
  };
  const node = getCreateChannelAnnouncer();
  assert.equal(node.getAttribute('role'), 'alert');
  assert.equal(node.getAttribute('aria-live'), 'assertive');
  assert.equal(parent.children.length, 1, 'mounted next to the visible error');
});

test('error path populates the region and success clears it', () => {
  const announcer = withExistingAnnouncer();
  announceCreateChannelError('No server selected');
  assert.equal(announcer.textContent, 'No server selected', 'failure is announced');
  clearCreateChannelAnnouncement();
  assert.equal(announcer.textContent, '', 'success leaves no stale failure');
});

test('the async submit wires the announcement without field association', () => {
  assert.match(SRC, /announceCreateChannelError\("No server selected"\)/,
    'the no-server failure populates the assertive region');
  assert.match(SRC, /clearCreateChannelAnnouncement\(\);\s*window\.closeModal\("create-channel-modal"\)/,
    'a successful create/update clears the announcer');
  assert.doesNotMatch(SRC, /flagFieldError\([^)]*"No server selected"/,
    'this path is announcement-only, not an aria-invalid/aria-describedby link');
  assert.doesNotMatch(SRC, /error\.textContent = "No server selected";\s*return;/,
    'no plain-visual-only write remains on this path');
});
