// A11y regression (WCAG 4.1.3 Status Messages): the add-friend QR scanner
// rewrote the visible #qr-scanner-status div ("Starting camera...", "Point
// camera at a QR code", "Camera access denied", "Click to start camera") with
// no role and no aria-live, so assistive tech was never told the camera state
// changed. The status node now carries polite live-region semantics. Scalar /
// attribute assertions on raw source bytes only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appHtml = readFileSync(
  process.env.PLEXICHAT_APP_HTML || new URL('../../src/app.html', import.meta.url),
  'utf8',
);
const qrJs = readFileSync(
  process.env.PLEXICHAT_QR_JS || new URL('../../src/js/friends/qr.js', import.meta.url),
  'utf8',
);

function statusTag() {
  const line = appHtml
    .split('\n')
    .find((l) => l.includes('id="qr-scanner-status"'));
  assert.ok(line, 'the visible #qr-scanner-status node must exist in app.html');
  return line;
}

test('QR camera status is a polite status live region', () => {
  const tag = statusTag();
  assert.match(tag, /role="status"/, 'status node must expose role=status');
  assert.match(tag, /aria-live="polite"/, 'status node must be polite');
  assert.match(tag, /aria-atomic="true"/, 're-announce whole status on change');
  assert.doesNotMatch(tag, /aria-live="off"/, 'live region must not be silenced');
  assert.doesNotMatch(tag, /aria-live="assertive"/, 'status must not be assertive');
});

test('the status node has exactly one role and one aria-live', () => {
  const tag = statusTag();
  assert.equal(
    (tag.match(/\brole\s*=/gi) || []).length, 1,
    'exactly one role attribute',
  );
  assert.equal(
    (tag.match(/\baria-live\s*=/gi) || []).length, 1,
    'exactly one aria-live attribute',
  );
});

test('the announced node is the async camera feedback target', () => {
  assert.match(
    qrJs,
    /getElementById\('qr-scanner-status'\)/,
    'module targets #qr-scanner-status',
  );
  assert.match(
    qrJs,
    /await navigator\.mediaDevices\.getUserMedia\(/,
    'camera acquisition is an async round-trip',
  );
  for (const msg of [
    'Starting camera',
    'Point camera at a QR code',
    'Camera access denied',
  ]) {
    assert.ok(qrJs.includes(msg), `status copy "${msg}" must reach the live region`);
  }
  assert.match(
    qrJs,
    /statusEl\.innerHTML\s*=\s*'<span class="status-text">/,
    'status writes replace the live region text',
  );
});
