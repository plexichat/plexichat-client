import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../../src/js/app.js', import.meta.url), 'utf8');
const attachments = fs.readFileSync(new URL('../../src/js/app/attachments.js', import.meta.url), 'utf8');
const attachmentUrls = fs.readFileSync(new URL('../../src/js/app/attachment-preview-urls.js', import.meta.url), 'utf8');
const lifecycle = fs.readFileSync(new URL('../../src/js/app/lifecycle.js', import.meta.url), 'utf8');
const modal = fs.readFileSync(new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8');
const mobile = fs.readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');
const cache = fs.readFileSync(new URL('../../src/js/api/cache.js', import.meta.url), 'utf8');

test('poll submission has no out-of-scope message composer variable', () => {
  assert.doesNotMatch(app, /createPollForm[\s\S]{0,1500}content\.startsWith/);
});

test('attachment preview URLs are cached per file and revoked on prune and clear', () => {
  assert.match(attachments, /AppState\._attachmentPreviewUrls/);
  assert.match(attachments, /createAttachmentPreviewUrlCache/);
  assert.match(attachmentUrls, /urlApi\.revokeObjectURL\(url\)/);
  assert.match(attachmentUrls, /clear\(\)\s*\{[\s\S]{0,200}revokeObjectURL/);
  assert.match(attachments, /function clearAttachmentPreviews[\s\S]{0,400}\.clear\(\)/);
});

test('modal handlers are idempotently bound', () => {
  assert.match(modal, /modalCloseHandlersBound/);
});

test('mobile document gesture handlers are idempotently bound', () => {
  assert.match(mobile, /mobileTapDismissBound/);
  assert.match(mobile, /mobileSwipeBound/);
});

test('full cache invalidation clears persistent storage and ETags', () => {
  assert.match(cache, /_etagCache\.clear\(\)/);
  assert.match(cache, /safeStorageRemove\(localStorage, "plexichat_api_cache"\)/);
});

test('deep-link async callbacks attach rejection handlers', () => {
  assert.match(lifecycle, /Deep-link friend request failed/);
  assert.match(lifecycle, /Deep-link invite handling failed/);
});
