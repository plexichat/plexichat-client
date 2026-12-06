import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { isSafeWebUrl } = await import('../../src/js/suite/shared/url-guard.js');

test('safe web and media URLs are accepted', () => {
    assert.equal(isSafeWebUrl('https://cdn.example/a.png'), true);
    assert.equal(isSafeWebUrl('http://example.test/x'), true);
    // Root-relative signed paths are resolved against the current origin.
    assert.equal(isSafeWebUrl('/suite/signed/path?x=1'), true);
    assert.equal(isSafeWebUrl('blob:https://chat.example/uuid', { allowBlob: true }), true);
});

test('dangerous schemes and control characters are rejected', () => {
    const payloads = [
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        'https://ok.test/x\nX-Evil: 1',
        'https://ok.test/x\u0000',
    ];
    for (const payload of payloads) {
        assert.equal(isSafeWebUrl(payload), false, `must reject ${JSON.stringify(payload)}`);
    }
    // blob: is opt-in — navigation targets must not accept it by default.
    assert.equal(isSafeWebUrl('blob:https://chat.example/uuid'), false);
    assert.equal(isSafeWebUrl(''), false);
    assert.equal(isSafeWebUrl(null), false);
});
