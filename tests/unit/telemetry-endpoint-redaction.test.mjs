// Regression: telemetry entries are batched and POSTed to
// /telemetry/response-times. record() used to buffer the raw endpoint, so an
// error/429 on a credential-bearing path (/webhooks/{id}/{token},
// /features/push/tokens/{token}) shipped the one-time secret to that sink.
// Scalar/string assertions only - no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const telemetrySrc = fs.readFileSync(
  new URL('../../src/js/telemetry.js', import.meta.url),
  'utf8',
);

const WEBHOOK_TOKEN = 'wh_sec_9cE1fZ2vN7qR4tY8uI0oP3aS';
const PUSH_TOKEN = 'push-secret-abc123XYZ';

function loadTelemetry() {
  const window = new Window();
  const { localStorage } = window;
  localStorage.setItem('plexichat-telemetry-enabled', 'true');

  const PlexiAPI = {
    baseUrl: 'https://chat.example.invalid',
    token: null,
    accessToken: null,
    async request() { return {}; },
  };
  const setIntervalStub = () => 1;
  const run = new Function(
    'window', 'localStorage', 'performance', 'PlexiAPI', 'setInterval',
    telemetrySrc,
  );
  run(window, localStorage, { now: () => 0 }, PlexiAPI, setIntervalStub);
  const telemetry = window.PlexiTelemetry;
  telemetry.stopFlushTimer();
  return { telemetry, PlexiAPI };
}

test('record() masks a webhook token before buffering the endpoint', () => {
  const { telemetry } = loadTelemetry();
  telemetry.record(`/webhooks/42/${WEBHOOK_TOKEN}?wait=true`, 'POST', 12, 200);
  assert.equal(telemetry.buffer.length, 1);
  assert.equal(telemetry.buffer[0].endpoint, '/webhooks/42/[REDACTED]');
  assert.equal(telemetry.buffer[0].endpoint.includes(WEBHOOK_TOKEN), false);
});

test('record() masks a push token before buffering the endpoint', () => {
  const { telemetry } = loadTelemetry();
  telemetry.record(`/features/push/tokens/${encodeURIComponent(PUSH_TOKEN)}`, 'POST', 9, 500);
  assert.equal(telemetry.buffer[0].endpoint, '/features/push/tokens/[REDACTED]');
  assert.equal(telemetry.buffer[0].endpoint.includes(PUSH_TOKEN), false);
});

test('flush() posts no credential to the telemetry sink', async () => {
  const { telemetry, PlexiAPI } = loadTelemetry();
  telemetry.record(`/webhooks/42/${WEBHOOK_TOKEN}`, 'POST', 12, 429);
  telemetry.record(`/features/push/tokens/${PUSH_TOKEN}`, 'POST', 9, 500);

  let url = null;
  let body = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (u, opts) => {
    url = u;
    body = opts.body;
    return { ok: true, status: 202 };
  };
  try {
    await telemetry.flush();
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(url, PlexiAPI.baseUrl + '/telemetry/response-times');
  assert.equal(body.includes(WEBHOOK_TOKEN), false, 'webhook token reached telemetry sink');
  assert.equal(body.includes(PUSH_TOKEN), false, 'push token reached telemetry sink');
  assert.equal(body.includes('[REDACTED]'), true);
});

test('source routes every buffered endpoint through the redactor', () => {
  assert.match(telemetrySrc, /endpoint: safeTelemetryEndpoint\(endpoint\)/);
  assert.doesNotMatch(telemetrySrc, /endpoint:\s*endpoint\s*,/);
});
