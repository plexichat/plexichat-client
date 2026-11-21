/**
 * The Stash viewer used to validate redeemed media URLs and stored link URLs
 * with a bare `new URL(value, origin)` + `protocol === http(s)` check. Unlike
 * the canonical guard used by the inline-preview path (media-url.js), that
 * check accepted obfuscated off-site authorities: `//evil.example/x`,
 * `/\evil.example/x`, and control-char forms such as "/\t/evil.example/x"
 * (the WHATWG parser strips the tab before resolving). Those URLs then reached
 * `<a>.href` on a download/link click, so a hostile redemption response could
 * send the user to an attacker origin.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { safeHref } = await import(
    '../../src/js/suite/apps/plexistash/viewer.js'
);

test('viewer href guard admits safe http(s) and root-relative URLs', () => {
    const absolute = safeHref('https://cdn.example.test/media/file.png?token=1');
    assert.equal(typeof absolute, 'string');
    assert.equal(absolute.startsWith('https://cdn.example.test/'), true);

    const relative = safeHref('/api/v1/media/file.png');
    assert.equal(typeof relative, 'string');
    assert.equal(/^https?:\/\//.test(relative), true);
});

test('viewer href guard rejects obfuscated off-site authorities', () => {
    const hostile = [
        '//evil.example/x.png',
        '/\\evil.example/x.png',
        '\\\\evil.example/x.png',
        '/\t/evil.example/x.png',
        '/\n/evil.example/x.png',
        '/\r/evil.example/x.png',
        '/\u0000/evil.example/x.png',
    ];
    for (const value of hostile) {
        assert.equal(safeHref(value), null, `must reject obfuscated authority: ${JSON.stringify(value)}`);
    }
});

test('viewer href guard rejects active and non-http(s) schemes', () => {
    for (const value of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        'blob:https://example.test/uuid',
    ]) {
        assert.equal(safeHref(value), null, `must reject scheme: ${value}`);
    }
    assert.equal(safeHref(null), null);
    assert.equal(safeHref(''), null);
});
