/**
 * Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
 * Messages): the retained PlexiStash upload-queue completion counter ("N of
 * M") was repainted with a bare textContent assignment on add/start/cancel/
 * done/failed, with no role, no accessible name and no live-region semantics.
 * The sync helper now paints the text, its name and the live semantics from
 * the same normalized counts on every update path. Scalar/attribute
 * assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  normalizeUploadCount,
  uploadQueueCountLabel,
  syncUploadQueueCount,
} from '../../src/js/suite/apps/plexistash/upload-count-aria.js';

const UPLOAD_SRC = readFileSync(
  new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url),
  'utf8',
);

function stubNode() {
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

test('upload counts normalize untrusted values', () => {
  assert.equal(normalizeUploadCount(3), 3);
  assert.equal(normalizeUploadCount('7'), 7);
  assert.equal(normalizeUploadCount(-4), 0);
  assert.equal(normalizeUploadCount('nope'), 0);
  assert.equal(normalizeUploadCount(2.9), 2);
  assert.equal(normalizeUploadCount(Infinity), 0);
});

test('accessible name mirrors the painted N of M counter', () => {
  assert.equal(uploadQueueCountLabel(0, 2), '0 of 2 uploads complete');
  assert.equal(uploadQueueCountLabel(3, 5), '3 of 5 uploads complete');
  assert.equal(uploadQueueCountLabel(0, 0), 'No uploads');
  assert.equal(uploadQueueCountLabel('x', '9'), '0 of 9 uploads complete');
});

test('sync paints text, name and live semantics together', () => {
  const node = stubNode();
  assert.equal(syncUploadQueueCount(node, 1, 2), true);
  assert.equal(node.textContent, '1 of 2');
  assert.equal(node.getAttribute('role'), 'status');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(node.getAttribute('aria-label'), '1 of 2 uploads complete');
  // A later count change rewrites the very same node's name with its text.
  syncUploadQueueCount(node, 2, 2);
  assert.equal(node.textContent, '2 of 2');
  assert.equal(node.getAttribute('aria-label'), '2 of 2 uploads complete');
  assert.equal(syncUploadQueueCount(null, 1, 2), false);
});

test('every upload count write routes through the sync helper', () => {
  assert.match(UPLOAD_SRC, /import \{ syncUploadQueueCount \} from '\.\/upload-count-aria\.js';/);
  assert.match(UPLOAD_SRC, /syncUploadQueueCount\(queueCountEl, done, rows\.length\);/);
  assert.doesNotMatch(
    UPLOAD_SRC,
    /queueCountEl\.textContent\s*=/,
    'no path paints text without syncing the name',
  );
});
