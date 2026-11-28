/**
 * UX-136 regression: the avatar-preview async upload handler disabled its
 * button and painted a spinner plus "Uploading..." while PlexiAPI.uploadAvatar()
 * was in flight, but never exposed aria-busy on the in-flight button or on the
 * #avatar-preview-modal dialog region -- unlike its sibling profile submit
 * handlers (edit.js, status.js), which mark both the control and the in-flight
 * region busy and clear it on every completion path.
 * Plain stubs; scalar / attribute assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  new URL('../../src/js/settings/profile/index.js', import.meta.url), 'utf8'
);

function extractUploadHandler(source) {
  const marker = "uploadBtn.innerHTML = window.renderSpinner('sm') + ' Uploading...';";
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, 'avatar upload busy-label marker present');
  const start = source.lastIndexOf('uploadBtn.onclick = async () => {', at);
  assert.notEqual(start, -1, 'avatar upload handler present');
  const arrow = source.indexOf('=> {', start);
  const bodyStart = source.indexOf('{', arrow) + 1;
  let depth = 1;
  let i = bodyStart;
  for (; i < source.length && depth > 0; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
  }
  assert.equal(depth, 0, 'handler body balanced');
  return source.slice(bodyStart, i - 1);
}

const body = extractUploadHandler(src);

function makeHarness() {
  function stubNode() {
    const attrs = Object.create(null);
    return {
      disabled: false,
      textContent: '',
      innerHTML: '',
      dataset: {},
      focused: false,
      attrs,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; },
      focus() { this.focused = true; },
    };
  }
  const uploadBtn = stubNode();
  const modal = stubNode();
  const changeBtn = stubNode();
  const error = { textContent: '' };
  const doc = {
    getElementById(id) { return id === 'change-avatar-btn' ? changeBtn : null; },
  };
  const win = {
    renderSpinner: () => '<span class="spinner"></span>',
    showToast() {},
  };
  let resolve;
  let reject;
  const gate = new Promise((res, rej) => { resolve = res; reject = rej; });
  const api = { uploadAvatar: () => gate, invalidateCache() {} };
  const handler = new Function(
    'uploadBtn', 'modal', 'error', 'document', 'window', 'PlexiAPI', 'file',
    'clearFieldError', 'flagFieldError', 'closeModal', 'refreshAvatarCache',
    'updateAccountDisplay', 'loadUser', 'AppState', 'currentUser',
    `return async () => {\n${body}\n};`
  )(
    uploadBtn, modal, error, doc, win, api, { name: 'avatar.png' },
    () => {}, () => {}, () => {}, () => {}, () => {}, async () => {},
    {}, { avatar_url: '' }
  );
  return { handler, uploadBtn, modal, gate, resolve, reject };
}

async function exercise(outcome) {
  const h = makeHarness();
  const pending = h.handler();
  await Promise.resolve();

  assert.equal(h.uploadBtn.disabled, true, 'upload button disabled in flight');
  assert.equal(h.uploadBtn.getAttribute('aria-busy'), 'true', 'button busy in flight');
  assert.equal(h.modal.getAttribute('aria-busy'), 'true', 'dialog region busy in flight');
  assert.match(h.uploadBtn.innerHTML, /Uploading/, 'busy label shown');

  if (outcome === 'throw') h.reject(new Error('offline'));
  else if (outcome === 'error') h.resolve({ error: { message: 'too large' } });
  else h.resolve({ avatar_url: 'https://cdn.example/a.png' });
  await pending;

  assert.equal(h.uploadBtn.disabled, false, 'button re-enabled after settle');
  assert.equal(h.uploadBtn.getAttribute('aria-busy'), null, 'button busy cleared');
  assert.equal(h.modal.getAttribute('aria-busy'), null, 'dialog busy cleared');
  assert.equal(h.uploadBtn.textContent, 'Upload Avatar', 'original label restored');
}

test('avatar upload exposes aria-busy on button and dialog while in flight', async () => {
  await exercise('error');
});

test('avatar upload clears aria-busy on a resolved API error', async () => {
  await exercise('error');
});

test('avatar upload clears aria-busy after a thrown network failure', async () => {
  await exercise('throw');
});

test('avatar upload clears aria-busy on success', async () => {
  await exercise('success');
});

test('avatar upload handler follows the sibling busy-aria contract', () => {
  assert.equal(
    (body.match(/uploadBtn\.setAttribute\('aria-busy', 'true'\)/g) || []).length, 1,
    'button marked busy exactly once on start'
  );
  assert.equal(
    (body.match(/modal\?\.setAttribute\?\.\('aria-busy', 'true'\)/g) || []).length, 1,
    'dialog region marked busy exactly once on start'
  );
  assert.equal(
    (body.match(/uploadBtn\.removeAttribute\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear button aria-busy'
  );
  assert.equal(
    (body.match(/modal\?\.removeAttribute\?\.\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear dialog aria-busy'
  );
});
