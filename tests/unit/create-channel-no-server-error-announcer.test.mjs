// A11y regression (WCAG 4.1.3 Status Messages): the channel-create submit
// handler wrote "No server selected" straight into the plain
// #create-channel-error div with no role and no aria-live, so screen readers
// were never told the async submit failed -- while the sibling validation
// paths in the same handler use flagFieldError (role=alert,
// aria-live=assertive). The old announcer then created its aria-live region
// lazily inside the error path, setting role/aria-live and the message text in
// one tick, which assistive tech never observes because the region was not yet
// in the accessibility tree. The region is now created once, up front, by
// initCreateChannelAnnouncer() during composer setup; announce/clear only ever
// write its text. Plain DOM stubs + scalar/attribute assertions only; no
// happy-dom DOM deep-diff (scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initCreateChannelAnnouncer,
  getCreateChannelAnnouncer,
  announceCreateChannelError,
  clearCreateChannelAnnouncement,
} from '../../src/js/app/create-channel-error-announcer.js';

const SRC = readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8',
);

function makeStub(doc, id) {
  const attrs = new Map();
  return {
    id,
    textContent: '',
    parentNode: null,
    children: [],
    getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    setAttribute(n, v) { attrs.set(n, String(v)); },
    removeAttribute(n) { attrs.delete(n); },
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      if (doc && child.id) doc.byId.set(child.id, child);
      return child;
    },
  };
}

function freshDoc({ withAnnouncer = false } = {}) {
  const byId = new Map();
  let created = 0;
  const doc = {
    byId,
    body: null,
    get created() { return created; },
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { created += 1; const el = makeStub(doc, ''); el.tag = tag; return el; },
  };
  doc.body = makeStub(doc, 'body');
  const formGroup = makeStub(doc, 'form-group');
  const error = makeStub(doc, 'create-channel-error');
  formGroup.appendChild(error);
  if (withAnnouncer) {
    formGroup.appendChild(makeStub(doc, 'create-channel-error-announcer'));
  }
  globalThis.document = doc;
  return { doc, error, formGroup };
}

test('init creates one persistent assertive region up front with empty text', () => {
  const { doc, formGroup } = freshDoc();
  const region = initCreateChannelAnnouncer();
  assert.equal(doc.created, 1, 'exactly one element created, at init');
  assert.equal(region.id, 'create-channel-error-announcer');
  assert.equal(region.className, 'pcx-sr-only');
  assert.equal(region.getAttribute('role'), 'alert');
  assert.equal(region.getAttribute('aria-live'), 'assertive');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
  assert.equal(region.textContent, '', 'no stale text at creation time');
  assert.equal(formGroup.children.length, 2, 'mounted next to the visible error');
  assert.equal(initCreateChannelAnnouncer(), region, 'a second init reuses the region');
  assert.equal(doc.created, 1, 'still one creation after a second init');
  assert.equal(getCreateChannelAnnouncer(), region, 'lookup finds the setup region');
});

test('announce only writes text to the pre-created region, never creates one', () => {
  const { doc } = freshDoc();
  const region = initCreateChannelAnnouncer();
  const createdAtInit = doc.created;
  announceCreateChannelError('No server selected');
  assert.equal(region.textContent, 'No server selected', 'failure text is written');
  assert.equal(doc.created, createdAtInit, 'announce creates no element');
  announceCreateChannelError('');
  assert.equal(region.textContent, '', 'empty message clears the text');
  clearCreateChannelAnnouncement();
  assert.equal(region.textContent, '');
});

test('announce without init cannot create a region (lazy creation removed)', () => {
  const { doc } = freshDoc();
  assert.equal(getCreateChannelAnnouncer(), null);
  announceCreateChannelError('No server selected');
  assert.equal(doc.created, 0, 'no aria-live element is created on announce');
});

test('an already-mounted region is reused and its semantics repaired at init', () => {
  const { doc } = freshDoc({ withAnnouncer: true });
  const region = initCreateChannelAnnouncer();
  assert.equal(doc.created, 0, 'no new node when one is already mounted');
  assert.equal(region.getAttribute('role'), 'alert');
  assert.equal(region.getAttribute('aria-live'), 'assertive');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
});

test('composer setup initializes the region before any submit can announce', () => {
  assert.match(SRC,
    /import \{[\s\S]*?initCreateChannelAnnouncer[\s\S]*?\} from '\.\/create-channel-error-announcer\.js'/,
    'composer imports the up-front initializer');
  assert.match(SRC, /setupComposerListeners\(\)[\s\S]*?initCreateChannelAnnouncer\(\)/,
    'the initializer is called during composer setup');
  const initIdx = SRC.indexOf('initCreateChannelAnnouncer()');
  const announceIdx = SRC.indexOf('announceCreateChannelError(');
  assert.equal(initIdx > -1 && initIdx < announceIdx, true,
    'region is initialized before the announce call site in the file');
  assert.match(SRC, /announceCreateChannelError\("No server selected"\)/);
  assert.match(SRC, /clearCreateChannelAnnouncement\(\);\s*window\.closeModal\("create-channel-modal"\)/);
  assert.doesNotMatch(SRC, /flagFieldError\([^)]*"No server selected"/,
    'the field-association path is untouched');
});
