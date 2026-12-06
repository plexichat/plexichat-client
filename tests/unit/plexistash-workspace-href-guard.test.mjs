/**
 * The PlexiStash workspace assigns server-controlled URLs to `<a>.href` in
 * three places: the stored link field, the one-time download flow and the
 * version-download flow. Those used to be gated by a local `safeHttpUrl()` that
 * did a bare `new URL(value, origin)` + `protocol === http(s)` check. The
 * WHATWG parser strips ASCII control characters before resolving, and a
 * leading `//`, `/\` or `\\` is an authority, so values such as
 * `"/\t/evil.example/x"` parse as `https://evil.example/x` while still
 * passing that protocol check. They then reach a clickable href.
 *
 * The sibling viewer path (viewer.js::safeHref) and the inline preview both
 * delegate to the canonical `media-url.js::safeMediaUrl` guard, which refuses
 * those obfuscated authorities and every non-http(s) scheme. This suite pins
 * the workspace href guard to the same canonical standard.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;

const { safeHttpUrl } = await import(
    '../../src/js/suite/apps/plexistash/workspace.js'
);

const BASE = 'https://app.example/app.html';

test('the unchecked parse really resolves obfuscated values off-site', () => {
    for (const payload of [
        '//evil.example/x',
        '/\\evil.example/x',
        '\\\\evil.example/x',
        '/\t/evil.example/x',
        '/\n/evil.example/x',
    ]) {
        assert.equal(new URL(payload, BASE).hostname, 'evil.example', payload);
    }
});

test('workspace href guard rejects obfuscated off-site authorities', () => {
    for (const payload of [
        '//evil.example/x',
        '/\\evil.example/x',
        '\\\\evil.example/x',
        '/\t/evil.example/x',
        '/\n/evil.example/x',
        '/\r/evil.example/x',
        '/\u0000/evil.example/x',
    ]) {
        assert.equal(safeHttpUrl(payload), null, `must reject obfuscated authority: ${JSON.stringify(payload)}`);
    }
});

test('workspace href guard rejects active and non-http(s) schemes', () => {
    for (const payload of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'java\tscript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        'blob:https://app.example/uuid',
    ]) {
        assert.equal(safeHttpUrl(payload), null, `must reject scheme: ${payload}`);
    }
    assert.equal(safeHttpUrl(null), null);
    assert.equal(safeHttpUrl(''), null);
});

test('workspace href guard still admits legitimate URLs (no check weakened)', () => {
    const absolute = safeHttpUrl('https://cdn.example.test/media/file.png?token=1');
    assert.equal(typeof absolute, 'string');
    assert.equal(absolute.startsWith('https://cdn.example.test/'), true);

    const relative = safeHttpUrl('/api/v1/stash/media/1');
    assert.equal(typeof relative, 'string');
    assert.equal(/^https?:\/\//.test(relative), true);

    assert.equal(safeHttpUrl('http://cdn.example.test/x'), 'http://cdn.example.test/x');
});

test('the workspace href guard delegates to the canonical media URL guard', () => {
    const source = readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /import \{ safeMediaUrl \} from '\.\/media-url\.js'/);
    assert.match(source, /export function safeHttpUrl\(value\) \{\s*return safeMediaUrl\(value\);\s*\}/);
    assert.equal(/\/\^https\?:\$\/\.test\(parsed\.protocol\)/.test(source), false);
});
