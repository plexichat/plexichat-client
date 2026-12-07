/**
 * UX-76 feedback completeness (WCAG 4.1.3): deleting a server sticker is a
 * media/icon removal. Both the refused ({error}) and thrown (transport)
 * outcomes must announce the reason, success must announce completion, and the
 * delete control must never be left disabled/busy. The sibling server-icon
 * upload and emoji-delete flows already do this; the sticker path had a bare
 * await with no success toast, no catch and no in-flight guard.
 * Plain scalar/attribute source assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = process.env.UX76_SRC
  || new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url);
const src = readFileSync(SRC, 'utf8');

function deleteHandler() {
  const i = src.indexOf('deleteBtn.onclick');
  assert.ok(i >= 0, 'the sticker delete handler must be present');
  const end = src.indexOf('\n        };', i);
  assert.ok(end > i, 'the sticker delete handler body must be intact');
  return src.slice(i, end);
}

test('a thrown sticker delete is captured instead of escaping as a bare rejection', () => {
  const h = deleteHandler();
  assert.match(
    h,
    /catch\s*\(\s*err\s*\)\s*\{/,
    'the delete await must be wrapped in a catch that binds the rejection',
  );
  assert.match(
    h,
    /const reason\s*=\s*typeof err\?\.message\s*===\s*'string'\s*\?\s*err\.message\.trim\(\)\s*:\s*''/,
    'the rejection message must be read as the reason with a safe fallback',
  );
});

test('both the refused and the thrown paths announce the reason', () => {
  const h = deleteHandler();
  assert.match(
    h,
    /showToast\('Failed to delete sticker: '\s*\+\s*\(reason\s*\|\|\s*'request failed'\)/,
    'the error toast must name the thrown reason',
  );
  assert.match(
    h,
    /showToast\('Failed to delete sticker: '\s*\+\s*\(result\.error\.message\s*\|\|\s*'request failed'\)/,
    'a refused delete must still announce its server reason',
  );
});

test('a successful delete announces completion', () => {
  const h = deleteHandler();
  assert.match(
    h,
    /showToast\('Sticker deleted',\s*'success'\)/,
    'a completed delete must announce success',
  );
});

test('the delete control cannot stay stuck busy/disabled', () => {
  const h = deleteHandler();
  assert.match(
    h,
    /runSingleFlight\(\s*deleteBtn\s*,/,
    'the in-flight delete must be fenced through the shared single-flight helper',
  );
  const helperAt = src.indexOf('function runSingleFlight(');
  assert.ok(helperAt >= 0, 'the shared single-flight helper must exist');
  const nextFn = src.indexOf('\nfunction ', helperAt + 10);
  const helper = src.slice(helperAt, nextFn === -1 ? undefined : nextFn);
  assert.match(
    helper,
    /btn\.disabled\s*=\s*true/,
    'the in-flight delete must mark the control busy',
  );
  assert.match(
    helper,
    /btn\.setAttribute\('aria-busy',\s*'true'\)/,
    'the in-flight delete must expose aria-busy',
  );
  assert.match(
    helper,
    /btn\.disabled\s*=\s*false/,
    'every outcome (including a throw) must release the control',
  );
  assert.match(
    helper,
    /btn\.removeAttribute\('aria-busy'\)/,
    'every outcome must clear aria-busy',
  );
  assert.match(
    helper,
    /\.then\(\s*release\s*,\s*release\s*\)/,
    'both settle paths must release the control',
  );
});
