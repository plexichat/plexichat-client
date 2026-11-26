// A11y regression (WCAG 4.1.3 Status Messages): the add-friend QR scanner
// wrote a failed async camera acquisition (navigator.mediaDevices.getUserMedia)
// into a plain inline <div class="error-message" id="qr-scanner-error"> with no
// role and no aria-live, so screen readers were never told the async action
// failed. The inline error now carries assertive alert live-region semantics.
// Scalar / attribute assertions on raw source bytes; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appHtml = readFileSync(
  process.env.PLEXICHAT_APP_HTML
    || new URL('../../src/app.html', import.meta.url),
  'utf8',
);
const qrJs = readFileSync(
  process.env.PLEXICHAT_QR_JS
    || new URL('../../src/js/friends/qr.js', import.meta.url),
  'utf8',
);

function qrErrorTag() {
  const line = appHtml
    .split('\n')
    .find((l) => l.includes('id="qr-scanner-error"'));
  assert.ok(line, 'the inline #qr-scanner-error node must exist in app.html');
  return line;
}

test('async QR camera failure is announced as an assertive alert', () => {
  const tag = qrErrorTag();
  assert.match(tag, /role="alert"/, 'error node must be an alert region');
  assert.match(
    tag,
    /aria-live="assertive"/,
    'error node must be announced assertively',
  );
  assert.doesNotMatch(tag, /aria-live="off"/, 'live region must not be silenced');
});

test('the QR error node has exactly one role and one aria-live', () => {
  const tag = qrErrorTag();
  assert.equal(
    (tag.match(/\brole\s*=/gi) || []).length,
    1,
    'exactly one role attribute',
  );
  assert.equal(
    (tag.match(/\baria-live\s*=/gi) || []).length,
    1,
    'exactly one aria-live attribute',
  );
});

test('the announced node is feedback for the async camera action', () => {
  assert.match(
    qrJs,
    /await navigator\.mediaDevices\.getUserMedia\(/,
    'camera acquisition is an async round-trip',
  );
  assert.match(
    qrJs,
    /errorEl\.textContent\s*=\s*'Could not access camera/,
    'the async failure writes the announced inline node',
  );
  assert.match(
    qrJs,
    /getElementById\('qr-scanner-error'\)/,
    'the async failure writes into the announced element',
  );
});
