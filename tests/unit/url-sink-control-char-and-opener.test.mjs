// Regressions for two URL/navigation sinks:
//
//  1. ui/sanitize.js::sanitizeUrl is the shared gate for attachment images,
//     avatars, stickers, markdown links, QR codes, etc. The WHATWG URL parser
//     strips ASCII control characters *before* resolving an input, so a value
//     like "/\t/evil.example/x.png" starts with a single "/" (looks like a safe
//     relative path to callers that pre-check the leading separator) but parses
//     as the off-site authority "//evil.example/x.png". The gate must reject
//     raw control characters before handing the value to `new URL(...)`.
//
//  2. api/url-safety.js::openSafeUrl is the single window.open sink. Unlike an
//     anchor with target="_blank", window.open does NOT imply `noopener`, so
//     without an explicit feature the opened document keeps `window.opener`
//     and can reverse-tab-nab this page. Callers must not be able to drop the
//     protection by supplying custom features (e.g. "noopener=0").
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://app.example/app.html' });
globalThis.window = window;

const { sanitizeUrl } = await import('../../src/js/ui/sanitize.js');
const { openSafeUrl } = await import('../../src/js/api/url-safety.js');

const BASE = 'https://app.example/app.html';

// Control characters the URL parser actually strips, turning a
// relative-looking value into an off-site authority.
const AUTHORITY_BYPASS = [
    ['tab after slash', '/\t/evil.example/x.png'],
    ['newline after slash', '/\n/evil.example/x.png'],
    ['carriage return after slash', '/\r/evil.example/x.png'],
    ['tab before backslash authority', '/\t\\evil.example/x.png'],
];

const CONTROL_CHAR_PAYLOADS = [
    ...AUTHORITY_BYPASS,
    ['NUL', '/\u0000/evil.example/x.png'],
    ['DEL', '/\u007f/evil.example/x.png'],
    ['unit separator', '/\u001f/evil.example/x.png'],
];

test('the control-char payload really resolves off-site without the fix', () => {
    for (const [name, payload] of AUTHORITY_BYPASS) {
        assert.equal(new URL(payload, BASE).hostname, 'evil.example', name);
    }
});

test('sanitizeUrl refuses control-char obfuscated URLs on every allowlist', () => {
    for (const [name, payload] of CONTROL_CHAR_PAYLOADS) {
        assert.equal(sanitizeUrl(payload), '', `${name}: default allowlist`);
        assert.equal(sanitizeUrl(payload, ['http:', 'https:', 'blob:']), '', `${name}: explicit allowlist`);
        assert.equal(sanitizeUrl(payload, ['http:', 'https:']), '', `${name}: image allowlist`);
    }
});

test('sanitizeUrl still accepts legitimate URLs (no check weakened)', () => {
    assert.equal(sanitizeUrl('https://cdn.example/a.png'), 'https://cdn.example/a.png');
    assert.equal(sanitizeUrl('/api/v1/media/1'), 'https://app.example/api/v1/media/1');
    assert.equal(sanitizeUrl('blob:https://app.example/uuid'), 'blob:https://app.example/uuid');
    assert.equal(sanitizeUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
});

function openCalls(features) {
    const calls = [];
    const fakeWin = { open(...args) { calls.push(args); return { fake: true }; } };
    const handle = openSafeUrl('/settings', '_blank', features, fakeWin);
    return { calls, handle };
}

test('openSafeUrl always passes noopener and noreferrer to window.open', () => {
    const { calls, handle } = openCalls('');
    assert.ok(handle, 'a safe same-origin URL is still opened');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], '/settings');
    assert.equal(calls[0][1], '_blank');
    const features = calls[0][2].toLowerCase();
    assert.match(features, /(?:^|,)noopener(?:,|$)/);
    assert.match(features, /(?:^|,)noreferrer(?:,|$)/);
});

test('caller-supplied features cannot drop or disable opener protection', () => {
    const { calls } = openCalls('width=600,noopener=0,noreferrer=0,popup');
    const features = calls[0][2].toLowerCase().split(',').map((t) => t.trim());
    assert.ok(features.includes('width=600'), 'legitimate features are preserved');
    assert.ok(features.includes('popup'), 'legitimate features are preserved');
    assert.ok(features.includes('noopener'), 'noopener cannot be disabled');
    assert.ok(features.includes('noreferrer'), 'noreferrer cannot be disabled');
    assert.equal(features.some((t) => /^(?:no)?opener=/.test(t)), false);
    assert.equal(features.some((t) => /^(?:no)?referrer=/.test(t)), false);
});

test('openSafeUrl still refuses unsafe targets without calling window.open', () => {
    const calls = [];
    const fakeWin = { open(...args) { calls.push(args); return {}; } };
    for (const payload of ['//evil.example/phish', 'javascript:alert(1)', 'https://evil.example/x']) {
        assert.equal(openSafeUrl(payload, '_blank', '', fakeWin), null, payload);
    }
    assert.equal(calls.length, 0);
});
