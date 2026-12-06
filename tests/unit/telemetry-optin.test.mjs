import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// Agent 31 L2: telemetry.js documents "Only collects data when user has opted
// in via settings", but the loader defaulted an *unset* preference to enabled
// and even wrote 'true' back to localStorage, and the settings toggle rendered
// checked by default. Opt-out collection contradicts the stated privacy
// stance, so the default is now off until the user explicitly opts in.

const telemetrySrc = fs.readFileSync(
  new URL('../../src/js/telemetry.js', import.meta.url),
  'utf8',
);
const togglesSrc = fs.readFileSync(
  new URL('../../src/js/settings/privacy/toggles.js', import.meta.url),
  'utf8',
);

function loadTelemetry(storedValue) {
  const window = new Window();
  const { localStorage } = window;
  if (storedValue !== null) {
    localStorage.setItem('plexichat-telemetry-enabled', storedValue);
  }

  const PlexiAPI = {
    baseUrl: '',
    token: null,
    accessToken: null,
    async request() {
      return {};
    },
  };
  const perf = { now: () => 0 };
  const intervals = [];
  const setIntervalStub = (fn, ms) => {
    intervals.push(ms);
    return intervals.length;
  };

  // The script is a plain browser script (no exports); run it with the
  // globals it expects so init()/wrapApiRequest() execute for real.
  const run = new Function(
    'window',
    'localStorage',
    'performance',
    'PlexiAPI',
    'setInterval',
    `${telemetrySrc}`,
  );
  run(window, localStorage, perf, PlexiAPI, setIntervalStub);

  const telemetry = window.PlexiTelemetry;
  return { telemetry, localStorage, intervals };
}

test('telemetry is disabled when no preference is stored', () => {
  const { telemetry, localStorage, intervals } = loadTelemetry(null);
  assert.equal(telemetry.enabled, false);
  // No default is written, so "unset" can never be mistaken for consent.
  assert.equal(localStorage.getItem('plexichat-telemetry-enabled'), null);
  assert.deepEqual(intervals, []);
});

test('telemetry only enables after an explicit opt-in', () => {
  const { telemetry, intervals } = loadTelemetry('true');
  assert.equal(telemetry.enabled, true);
  assert.deepEqual(intervals, [600000]);
  telemetry.stopFlushTimer();
});

test('an explicit opt-out stays disabled', () => {
  const { telemetry } = loadTelemetry('false');
  assert.equal(telemetry.enabled, false);
});

test('record() buffers nothing while disabled', () => {
  const { telemetry } = loadTelemetry(null);
  telemetry.record('/api/ping', 'GET', 12, 200);
  assert.equal(telemetry.buffer.length, 0);
});

test('the settings toggle defaults to unchecked (opt-in parity)', () => {
  assert.doesNotMatch(togglesSrc, /storedSetting === null \? true/);
  assert.match(togglesSrc, /const isEnabled = storedSetting === 'true';/);
});

test('a rejected flush puts the buffered entries back', async () => {
  const { telemetry } = loadTelemetry('true');
  telemetry.stopFlushTimer();
  telemetry.record('/api/ping', 'GET', 12, 200);
  telemetry.record('/api/me', 'GET', 20, 200);
  const endpoints = telemetry.buffer.map((entry) => entry.endpoint);
  assert.equal(endpoints.length, 2);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  try {
    await telemetry.flush();
  } finally {
    globalThis.fetch = originalFetch;
  }

  // flush() splices the entries out before the request. A rejected fetch used
  // to throw away that batch, so an offline client lost up to maxBufferSize
  // measurements on every failed attempt.
  assert.deepEqual(
    telemetry.buffer.map((entry) => entry.endpoint),
    endpoints,
  );
});

test('a non-2xx flush also keeps the entries for the next attempt', async () => {
  const { telemetry } = loadTelemetry('true');
  telemetry.stopFlushTimer();
  telemetry.record('/api/ping', 'GET', 12, 200);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  try {
    await telemetry.flush();
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(telemetry.buffer.length, 1);
  assert.equal(telemetry.buffer[0].endpoint, '/api/ping');
});
