// Regression: the WHATWG URL parser strips ASCII control characters from a
// URL before resolving it. A payload like "/\t/evil.example/x.png" is
// therefore read as the off-site authority "//evil.example/x.png" even
// though a leading-separator check that only inspects the first two code
// units ("/\t") mistakes it for a safe relative path.
//
// Both the attachment/media URL gate (MessageRenderer._normalizeMediaUrl) and
// the report-image preview gate (MessageUI.safeImagePreviewUrl) resolved the
// value with `new URL(...)` / sanitizeUrl *after* that shallow check, so an
// attacker-controlled attachment URL could drive an off-site resource load
// (IP + referrer leak / tracking pixel) from a chat message. Both gates now
// reject raw control characters outright, mirroring MessageParser._isSafeUrl.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');
// The window.* escape/sanitize bridges are intentionally NOT installed: the
// gates must use their statically imported helpers.
await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = window.MessageUI;

// Control characters that the URL parser actually strips, turning the payload
// into an off-site authority. These prove the bypass is real, not theoretical.
const AUTHORITY_BYPASS = [
    ['tab after slash', '/\t/evil.example/x.png'],
    ['newline after slash', '/\n/evil.example/x.png'],
    ['carriage return after slash', '/\r/evil.example/x.png'],
    ['tab before backslash authority', '/\t\\evil.example/x.png'],
];

// Every control character is rejected, including ones the parser would merely
// percent-encode (NUL, DEL) — legitimate media URLs never contain them.
const CONTROL_CHAR_PAYLOADS = [
    ...AUTHORITY_BYPASS,
    ['NUL', '/\u0000/evil.example/x.png'],
    ['DEL', '/\u007f/evil.example/x.png'],
    ['unit separator', '/\u001f/evil.example/x.png'],
];

test('the payload really resolves to an off-site authority without the fix', () => {
    for (const [name, payload] of AUTHORITY_BYPASS) {
        const resolved = new URL(payload, 'https://plexichat.example');
        assert.equal(resolved.hostname, 'evil.example', name);
    }
});

test('attachment/media URL gate rejects control-char obfuscated URLs', () => {
    for (const [name, payload] of CONTROL_CHAR_PAYLOADS) {
        assert.equal(
            MessageRenderer._normalizeMediaUrl(payload),
            '',
            `${name}: gate let the raw control character through`,
        );
        const host = document.createElement('div');
        host.innerHTML = MessageRenderer.renderAttachment('x.png', payload);
        assert.equal(
            host.querySelectorAll('a[href*="evil.example"], img[src*="evil.example"]').length,
            0,
            `${name}: off-site URL reached a rendered attribute`,
        );
    }
});

function previewFor(rawUrl) {
    document.body.innerHTML = '';
    const sel = document.createElement('select');
    sel.id = 'report-attachment';
    const opt = document.createElement('option');
    opt.dataset.url = rawUrl;
    sel.appendChild(opt);
    sel.selectedIndex = 0;
    const pre = document.createElement('div');
    pre.id = 'report-image-preview';
    const img = document.createElement('img');
    img.id = 'report-preview-img';
    pre.appendChild(img);
    document.body.append(sel, pre);
    MessageUI.updateReportPreview();
    return { img, pre };
}

test('report image preview rejects control-char obfuscated URLs', () => {
    for (const [name, payload] of CONTROL_CHAR_PAYLOADS) {
        assert.equal(MessageUI.safeImagePreviewUrl(payload), '', `${name}: gate accepted the URL`);
        const { img, pre } = previewFor(payload);
        assert.equal(img.getAttribute('src'), null, `${name}: off-site URL reached img src`);
        assert.equal(pre.style.display, 'none', `${name}: preview shown for unsafe URL`);
    }
});

test('legitimate media and relative image URLs still pass both gates', () => {
    assert.equal(
        MessageRenderer._normalizeMediaUrl('https://cdn.example/x.png'),
        'https://cdn.example/x.png',
    );
    assert.equal(
        MessageRenderer._normalizeMediaUrl('/api/v1/media/42.png'),
        '/api/v1/media/42.png',
    );
    assert.equal(
        MessageUI.safeImagePreviewUrl('/api/v1/media/42.png'),
        'https://plexichat.example/api/v1/media/42.png',
    );
    const { img, pre } = previewFor('/api/v1/media/42.png');
    assert.equal(img.getAttribute('src'), 'https://plexichat.example/api/v1/media/42.png');
    assert.equal(pre.style.display, 'block');
});
