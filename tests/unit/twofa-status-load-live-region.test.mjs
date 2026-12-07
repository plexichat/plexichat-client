// UX-Z31: loading the 2FA status is an async round-trip whose failure was
// written inline to #2fa-status purely visually (textContent) with no live
// region, so assistive tech never learned that the load had failed. The
// element now ships role="status" aria-live="polite" in settings.html.
// Assertions are scalar/attribute based; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(
    new URL('../../src/settings.html', import.meta.url), 'utf8',
);
const js = readFileSync(
    new URL('../../src/js/modules/settings/settings-profile.js', import.meta.url),
    'utf8',
);

test('settings.html exposes #2fa-status as a polite live region', () => {
    const tag = html.match(/<p\b[^>]*\bid="2fa-status"[^>]*>/);
    assert.ok(tag, '#2fa-status element ships in settings.html');
    assert.match(tag[0], /role="status"/, 'status role present');
    assert.match(tag[0], /aria-live="polite"/, 'polite live region present');
});

test('2FA status load failure is rendered inline after an async request', () => {
    assert.match(js, /await PlexiAPI\.get2FAStatus\(\)/, 'async status load present');
    assert.match(js, /Unable to load 2FA status\./, 'inline failure copy present');
});
