/**
 * Join-a-Server modal — async feedback regression.
 *
 * The invite form in app.html has a dedicated `#join-server-error` element and
 * a submit button, but its handler (listeners-composer.js) awaited
 * `window.joinServer(code)` with no visible busy state and never populated the
 * inline error on failure. The create-server form directly above it already
 * disables its button, shows a "Creating..." spinner and restores the label in
 * `finally`; the join path had none of that. So an expired / revoked / maxed
 * invite produced no inline explanation, the modal looked idle, and the button
 * could be clicked again while the first request was still in flight.
 *
 * Source-text assertions only: scalar/boolean checks, no happy-dom DOM diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMPOSER_JS = fs.readFileSync(
  fileURLToPath(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url),
  ),
  'utf8',
);

/** Isolate just the join-server-form submit handler body. */
function joinHandlerBody(source) {
  const start = source.indexOf('getElementById("join-server-form")');
  const end = source.indexOf('getElementById("create-channel-form")');
  assert.ok(
    start >= 0 && end > start,
    'could not isolate the join-server-form submit handler',
  );
  return source.slice(start, end);
}

const body = joinHandlerBody(COMPOSER_JS);

test('join button is disabled while the redeem request is in flight', () => {
  assert.match(
    body,
    /submitBtn\.disabled\s*=\s*true/,
    'the submit button must be disabled while joinServer() is pending',
  );
});

test('join button shows a clear "Joining..." label while busy', () => {
  assert.match(
    body,
    /Joining\.\.\./,
    'the user needs an immediate visible busy label on the join button',
  );
});

test('a failed redeem populates the inline join error', () => {
  // The failure path (`else` of `if (result)`, or `if (!result)`) must set the
  // inline error to a message that explains the invite may be invalid/expired,
  // revoked or fully used.
  assert.match(
    body,
    /(?:if\s*\(\s*!result\s*\)|else)\s*\{[\s\S]*?error\.textContent\s*=\s*["'][^"']*(?:invalid|expired|revoked|used)/i,
    'a falsy joinServer result must set #join-server-error so expired/revoked/maxed invites are explained',
  );
});

test('the join button is re-enabled in a finally block', () => {
  assert.match(
    body,
    /finally\s*\{[\s\S]*?submitBtn\.disabled\s*=\s*false/,
    'the button must be restored even when the join request throws',
  );
});
