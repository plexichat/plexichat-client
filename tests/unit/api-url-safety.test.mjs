// The centralized URL gate is the first line of defence against open redirects
// and javascript:/data: XSS at every navigation, redirect, open and fetch sink
// in the API + entry layer. Pin the exact contract here so a future "small"
// relaxation cannot quietly reopen those sinks.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    isSafeSameOriginUrl,
    resolveSafeNavigationTarget,
    isCredentialedCrossOrigin,
    prepareFetch,
    isSafeSessionBlobUrl,
} = await import('../../src/js/api/url-safety.js');

const BASE = 'https://app.example/oauth-callback.html?code=c&state=s';

test('navigation gate accepts same-origin paths and absolute URLs', () => {
    for (const value of [
        '/app.html',
        '/app.html?next=/settings#top',
        'https://app.example/app.html',
        '  /app.html  ',
    ]) {
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), true, value);
    }
    assert.equal(resolveSafeNavigationTarget('https://app.example/app.html?x=1', null, { base: BASE }), '/app.html?x=1');
});

test('navigation gate rejects javascript:, data: and other non-network schemes', () => {
    for (const value of [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'blob:https://evil.example/uuid',
        'about:blank',
        '',
        null,
        undefined,
    ]) {
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), false, String(value));
        assert.equal(resolveSafeNavigationTarget(value, '/index.html', { base: BASE }), '/index.html', String(value));
    }
});

test('navigation gate rejects protocol-relative and backslash authority forms', () => {
    for (const value of [
        '//evil.example/phish',
        '/\\evil.example/phish',
        '\\/evil.example/phish',
        '\\\\evil.example\\phish',
        '  //evil.example/phish  ',
        'https://evil.example/phish',
        'https://user:pass@app.example/app.html',
        '/app.html\njavascript:alert(1)',
    ]) {
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), false, JSON.stringify(value));
        assert.equal(resolveSafeNavigationTarget(value, '/index.html', { base: BASE }), '/index.html', JSON.stringify(value));
    }
});

test('fetch policy refuses dangerous URLs outright', () => {
    for (const value of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x', '/\\evil.example/x']) {
        assert.equal(prepareFetch(value, { base: BASE, credentials: 'include' }), null, value);
    }
});

test('fetch policy keeps credentials on same-origin targets', () => {
    const prepared = prepareFetch('https://app.example/api/v1/users/@me', {
        base: BASE,
        credentials: 'include',
        headers: { Authorization: 'Bearer secret', Accept: 'application/json' },
    });
    assert.equal(prepared.crossOrigin, false);
    assert.equal(prepared.credentials, 'include');
    assert.equal(prepared.headers.Authorization, 'Bearer secret');
    assert.equal(prepared.headers.Accept, 'application/json');
});

test('fetch policy withholds credentials from cross-origin targets', () => {
    const url = 'https://cdn.example/media/a.png';
    assert.equal(isCredentialedCrossOrigin(url, { base: BASE, credentials: 'include' }), true);
    const prepared = prepareFetch(url, {
        base: BASE,
        credentials: 'include',
        headers: {
            Authorization: 'Bearer secret',
            'X-API-Access-Token': 'mirror',
            Cookie: 'session=secret',
            Accept: 'image/*',
        },
    });
    assert.equal(prepared.crossOrigin, true);
    assert.equal(prepared.credentials, 'omit', 'cross-origin fetches must send no cookies');
    assert.equal(prepared.headers.Authorization, undefined);
    assert.equal(prepared.headers['X-API-Access-Token'], undefined);
    assert.equal(prepared.headers.Cookie, undefined);
    assert.equal(prepared.headers.Accept, 'image/*');
});

test('download gate accepts only session blob URLs', () => {
    assert.equal(isSafeSessionBlobUrl('blob:https://app.example/uuid'), true);
    assert.equal(isSafeSessionBlobUrl('blob:http://app.example/uuid'), true);
    assert.equal(isSafeSessionBlobUrl('javascript:alert(1)'), false);
    assert.equal(isSafeSessionBlobUrl('data:text/html,x'), false);
    assert.equal(isSafeSessionBlobUrl('/api/v1/export'), false);
});
