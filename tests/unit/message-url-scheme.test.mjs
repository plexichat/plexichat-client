// Regression: the message URL gate must reject protocol-relative URLs
// (`//host/path`). The scheme allow list contains "/", and
// "//host/path".startsWith("/") is true, so both MessageParser._isSafeUrl and
// MessageRenderer._normalizeMediaUrl accepted them. That contradicted the
// documented contract ("protocol-relative URLs are NOT accepted here on
// purpose") and let an attacker-controlled emoji / attachment URL load an
// off-site resource — a tracking pixel / IP + referrer leak.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');

test('MessageParser._isSafeUrl rejects protocol-relative URLs', () => {
    assert.equal(MessageParser._isSafeUrl('//evil.com/x.png'), false);
    // Surrounding whitespace must not smuggle the form past the gate.
    assert.equal(MessageParser._isSafeUrl('  //evil.com/x.png  '), false);
});

test('MessageParser._isSafeUrl rejects backslash authority forms', () => {
    // A browser's URL parser treats a backslash as a forward slash for
    // http(s), so "/\host", "\/host" and "\\host" resolve to the same
    // off-site authority as "//host". The old gate only looked for the
    // literal "//", so these slipped an attacker-controlled emoji URL past
    // the allow list.
    assert.equal(MessageParser._isSafeUrl('/\\evil.com/x.png'), false);
    assert.equal(MessageParser._isSafeUrl('\\/evil.com/x.png'), false);
    assert.equal(MessageParser._isSafeUrl('\\\\evil.com/x.png'), false);
    assert.equal(MessageParser._isSafeUrl('  /\\evil.com/x.png  '), false);
    // A lone leading backslash is a path separator to the parser, not an
    // authority, so the normal relative-path forms stay accepted.
    assert.equal(MessageParser._isSafeUrl('/api/v1/media/x'), true);
});

test('MessageParser._isSafeUrl still accepts the intended schemes', () => {
    assert.equal(MessageParser._isSafeUrl('https://cdn.example/x.png'), true);
    assert.equal(MessageParser._isSafeUrl('http://cdn.example/x.png'), true);
    assert.equal(MessageParser._isSafeUrl('/api/v1/media/x'), true);
    assert.equal(MessageParser._isSafeUrl('mailto:a@b.example'), true);
    assert.equal(MessageParser._isSafeUrl('javascript:alert(1)'), false);
    assert.equal(MessageParser._isSafeUrl('data:text/html,x'), false);
    assert.equal(MessageParser._isSafeUrl(''), false);
});

test('MessageRenderer._normalizeMediaUrl rejects protocol-relative URLs', () => {
    // With no PLEXICHAT_API_URL configured the value must not survive to a
    // src/href attribute.
    assert.equal(MessageRenderer._normalizeMediaUrl('//evil.com/x.png'), '');
});

test('MessageRenderer._normalizeMediaUrl rejects backslash authority forms', () => {
    // Browsers read a leading backslash as a forward slash for http(s), so
    // the "/\", "\/" and "\\" spellings are the same off-site authority as
    // "//" and must not survive to a src/href either.
    assert.equal(MessageRenderer._normalizeMediaUrl('/\\evil.com/x.png'), '');
    assert.equal(MessageRenderer._normalizeMediaUrl('\\/evil.com/x.png'), '');
    assert.equal(MessageRenderer._normalizeMediaUrl('\\\\evil.com/x.png'), '');
});

test('MessageRenderer._normalizeMediaUrl keeps safe relative and absolute URLs', () => {
    assert.equal(
        MessageRenderer._normalizeMediaUrl('/api/v1/media/x.png'),
        '/api/v1/media/x.png',
    );
    assert.equal(
        MessageRenderer._normalizeMediaUrl('https://cdn.example/x.png'),
        'https://cdn.example/x.png',
    );
    assert.equal(MessageRenderer._normalizeMediaUrl('javascript:alert(1)'), '');
});
