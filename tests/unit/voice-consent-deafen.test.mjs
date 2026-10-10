import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const voice = fs.readFileSync(
  new URL('../../src/js/voice.js', import.meta.url),
  'utf8',
);

// H4: the recording-consent modal's "No" handler used to force the caller
// deafened and mute every remote audio element as a side effect of refusing
// recording, conflating recording consent with the user's mute/deafen state.
// Declining a recording must leave audio controls untouched — consent lives on
// its own flag (and is echoed to the server as consented: false).

const noHandlerStart = voice.indexOf("'#recording-consent-no'");
assert.ok(noHandlerStart !== -1, 'recording-consent-no handler present');
const noHandler = voice.slice(noHandlerStart, noHandlerStart + 700);

test('declining recording does not force deafen', () => {
  assert.doesNotMatch(noHandler, /isDeafened\s*=\s*true/);
  assert.doesNotMatch(noHandler, /audioEl\.muted\s*=\s*true/);
  assert.doesNotMatch(noHandler, /remoteStreams\.forEach/);
});

test('declining recording records the consent flag and notifies the server', () => {
  assert.match(noHandler, /this\._consented\s*=\s*false;/);
  assert.match(noHandler, /consented:\s*false/);
});

test('the toast no longer claims audio was muted', () => {
  assert.doesNotMatch(noHandler, /Audio has been muted/);
  assert.match(noHandler, /did not consent/);
});