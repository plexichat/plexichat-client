// Regression: a same-origin URL whose *normalized pathname* begins with a
// second slash used to be accepted by resolveSafeNavigationTarget(). The
// returned string (`//evil.example/...`) is a network-path reference: when it
// reaches location.href / window.open it is re-parsed against the document
// origin and navigates to https://evil.example/... — an open redirect that
// bypasses the same-origin gate. The URL parser also folds backslashes into
// slashes, so `https://app.example/\evil.example/...` produced the same shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://app.example/app.html' });
globalThis.window = window;

const {
    isSafeSameOriginUrl,
    resolveSafeNavigationTarget,
    navigateTo,
    openSafeUrl,
} = await import('../../src/js/api/url-safety.js');

const BASE = 'https://app.example/app.html';

test('a same-origin URL with a double-slash path cannot become an off-origin navigation target', () => {
    const payloads = [
        'https://app.example//evil.example/phish',
        'https://app.example///evil.example/phish',
        'https://app.example/\\evil.example/phish',
        'https://app.example/\\\\evil.example/phish',
        'https://app.example\\\\@evil.example/phish',
    ];
    for (const value of payloads) {
        // The raw input really is same-origin; the gate itself is not lying.
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), true, value);
        // But the emitted path must not be handed to a navigation sink.
        const target = resolveSafeNavigationTarget(value, '/index.html', { base: BASE });
        assert.equal(target, '/index.html', `normalized path for ${value}`);
        assert.equal(
            new URL(target, BASE).origin,
            new URL(BASE).origin,
            `resolved target for ${value} must stay on-origin`,
        );
    }
});

test('navigateTo and openSafeUrl never send a double-slash path to the browser', () => {
    const value = 'https://app.example//evil.example/phish';
    let assigned = null;
    let opened = null;
    const fakeWin = {
        location: {
            set href(v) { assigned = v; },
            get href() { return BASE; },
        },
        open(url) { opened = url; return {}; },
    };

    assert.equal(navigateTo(value, '/index.html', fakeWin), true);
    assert.equal(assigned, '/index.html');
    assert.equal(new URL(assigned, BASE).origin, new URL(BASE).origin);

    const handle = openSafeUrl(value, '_blank', '', fakeWin);
    assert.equal(handle, null, 'openSafeUrl refuses an unsafe target');
    assert.equal(opened, null, 'an unsafe target must not be opened at all');
});

test('legitimate same-origin paths are still navigable (no check weakened)', () => {
    const cases = [
        ['/app.html', '/app.html'],
        ['https://app.example/settings?tab=privacy#top', '/settings?tab=privacy#top'],
        ['  /channels/123  ', '/channels/123'],
        ['/app.html?next=/settings#top', '/app.html?next=/settings#top'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(resolveSafeNavigationTarget(input, '/index.html', { base: BASE }), expected, input);
    }
});
