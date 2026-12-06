import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const push = fs.readFileSync(
  new URL('../../src/js/features/push.js', import.meta.url),
  'utf8',
);

// PlexiAPI.request resolves with ``{error}`` rather than throwing, so the
// ``try { await PlexiAPI.unregister...() } catch`` in each handler never saw a
// refused removal: the disable flow dropped the local token and toasted
// "disabled", and the device row vanished and toasted "removed", while the
// server still held the endpoint. Each handler now answers the result first.

/** The listener body for a button, up to the closing ``});``. */
function handler(selector) {
  const start = push.indexOf(`'${selector}')`);
  assert.ok(start !== -1, `${selector} is wired`);
  const end = push.indexOf('});', start);
  assert.ok(end !== -1, `${selector} has a body`);
  return push.slice(start, end);
}

test('disabling push answers a refused unregister before clearing the token', () => {
  const body = handler('#disable-push-btn');
  const call = body.indexOf('PlexiAPI.unregisterPushToken(');
  const guard = body.indexOf('res.error');
  const clear = [
    "localStorage.removeItem('plexi_push_token')",
    "removeStorage('plexi_push_token')",
  ].map((call) => body.indexOf(call)).find((at) => at !== -1) ?? -1;
  const success = body.indexOf("showToast('Push notifications disabled'");
  assert.ok(call !== -1, 'the unregister is called');
  assert.ok(guard !== -1, 'the {error} result is read');
  assert.ok(guard > call, 'the result is read after the call');
  assert.ok(clear > guard, 'the local token is cleared only after the error check');
  assert.ok(success > guard, 'success is toasted only after the error check');
});

test('a refused disable restores the button so the flow can be retried', () => {
  const body = handler('#disable-push-btn');
  assert.match(
    body,
    /res\.error[\s\S]{0,400}?disableBtn\.disabled = false;[\s\S]{0,200}?return;/,
    'the error branch re-enables the button and returns before reporting success',
  );
  assert.match(body, /disableBtn\.textContent = 'Disable Push Notifications';/);
});

test('both unregister calls are wrapped in the bounded retry', () => {
  assert.match(
    push,
    /import \{ retryWhenTransient \} from '\.\.\/api\/retry\.js';/,
    'the retry helper is imported',
  );
  const wrapped = push.match(
    /retryWhenTransient\(\(\) =>\s*\n\s*PlexiAPI\.unregisterPushToken(ById)?\(/g,
  ) || [];
  assert.equal(wrapped.length, 2, 'both unregister calls go through the retry helper');
});

test('removing a device answers a refused unregister before reporting success', () => {
  const body = handler('.unregister-device-btn');
  const call = body.indexOf('PlexiAPI.unregisterPushTokenById(');
  const guard = body.indexOf('res.error');
  const success = body.indexOf("showToast('Device removed'");
  assert.ok(call !== -1, 'the unregister is called');
  assert.ok(guard !== -1, 'the {error} result is read');
  assert.ok(guard > call, 'the result is read after the call');
  assert.ok(success > guard, 'success is toasted only after the error check');
  assert.match(
    body,
    /res\.error[\s\S]{0,400}?btn\.disabled = false;[\s\S]{0,120}?return;/,
    'the error branch re-enables the button and returns before reporting success',
  );
});
