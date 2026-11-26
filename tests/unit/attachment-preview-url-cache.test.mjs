import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttachmentPreviewUrlCache } from '../../src/js/app/attachment-preview-urls.js';

// Counting object-URL API so every mint/revoke is observable.
function countingUrlApi() {
  let seq = 0;
  const created = [];
  const revoked = [];
  return {
    created,
    revoked,
    api: {
      createObjectURL() {
        const url = `blob:preview/${++seq}`;
        created.push(url);
        return url;
      },
      revokeObjectURL(url) {
        revoked.push(url);
      },
    },
  };
}

test('unchanged attachments are never re-minted on a repeat render', () => {
  const { api, created, revoked } = countingUrlApi();
  const cache = createAttachmentPreviewUrlCache(20, api);
  const files = [{ name: 'a.png' }, { name: 'b.png' }, { name: 'c.png' }];

  const first = files.map((f) => cache.get(f));
  const second = files.map((f) => cache.get(f));
  const third = files.map((f) => cache.get(f));

  assert.equal(created.length === 3, true); // one URL per file, ever
  assert.equal(second.every((u, i) => u === first[i]), true);
  assert.equal(third.every((u, i) => u === first[i]), true);
  assert.equal(new Set(first).size === 3, true); // distinct files, distinct URLs
  assert.equal(revoked.length === 0, true);
});

test('removing one attachment revokes only the removed file', () => {
  const { api, created, revoked } = countingUrlApi();
  const cache = createAttachmentPreviewUrlCache(20, api);
  const a = { name: 'a.png' };
  const b = { name: 'b.png' };
  const c = { name: 'c.png' };
  const queue = [a, b, c];
  const urls = queue.map((f) => cache.get(f));
  const createdBefore = created.length;

  queue.splice(1, 1); // remove b
  const after = queue.map((f) => cache.get(f));
  cache.prune(queue);

  assert.equal(created.length === createdBefore, true); // no churn on rerender
  assert.equal(after.length === 2, true);
  assert.equal(after[0] === urls[0] && after[1] === urls[2], true);
  assert.equal(revoked.length === 1, true);
  assert.equal(revoked[0] === urls[1], true); // b's URL, not a's or c's
  assert.equal(cache.size === 2, true);
});

test('cache is hard-bounded and evicts the oldest URL', () => {
  const { api, created, revoked } = countingUrlApi();
  const cache = createAttachmentPreviewUrlCache(3, api);
  const files = Array.from({ length: 8 }, (_, i) => ({ name: `${i}.png` }));

  files.forEach((f) => cache.get(f));

  assert.equal(cache.size === 3, true); // never exceeds the cap
  assert.equal(created.length === 8, true);
  assert.equal(revoked.length === 5, true); // every eviction revoked exactly once
  assert.equal(new Set(created).size === created.length, true);
});

test('clear revokes every live URL and empties the cache', () => {
  const { api, revoked } = countingUrlApi();
  const cache = createAttachmentPreviewUrlCache(20, api);
  const files = [{ name: 'a.png' }, { name: 'b.png' }];
  const urls = files.map((f) => cache.get(f));

  cache.clear();

  assert.equal(revoked.length === 2, true);
  assert.equal(revoked.includes(urls[0]) && revoked.includes(urls[1]), true);
  assert.equal(cache.size === 0, true);
  assert.equal(cache.urls().length === 0, true);
});

test('simulated 20-image queue: repeated renders mint only the initial URLs', () => {
  const { api, created, revoked } = countingUrlApi();
  const cache = createAttachmentPreviewUrlCache(20, api);
  const files = Array.from({ length: 20 }, (_, i) => ({ name: `i${i}.png` }));

  for (let render = 0; render < 50; render++) {
    files.forEach((f) => cache.get(f));
    cache.prune(files);
  }

  assert.equal(created.length === 20, true); // was 1000 before the fix
  assert.equal(revoked.length === 0, true); // was 980 before the fix
  assert.equal(cache.size === 20, true);
});
