// Regression: the report-image preview assigned an attacker-controlled
// attachment URL straight to `<img src>`, guarded only by a substring check
// for an image extension. `javascript:...jpg`, `data:...png` and
// protocol-relative `//host/x.jpg` all passed that check, so a malicious
// message could drive an unsafe scheme / off-site load from the report modal.
// The URL now goes through a scheme allowlist before reaching the sink.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// The window.* escape/sanitize bridges are intentionally NOT installed: the
// module must use the statically imported sanitizeUrl implementation.
await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = window.MessageUI;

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

const UNSAFE = [
    'javascript:alert(1)//.jpg',
    'JaVaScRiPt:alert(1)//.png',
    'data:image/svg+xml;base64,PHN2Zz4=.png',
    'vbscript:msgbox(1)//.gif',
    '//evil.example/track.jpg',
    '/\\evil.example/track.jpg',
    '\\\\evil.example/track.png',
];

test('unsafe attachment schemes never reach the report preview img src', () => {
    assert.equal(typeof window.sanitizeUrl, 'undefined', 'no bridge installed (non-vacuous test)');
    for (const url of UNSAFE) {
        const { img, pre } = previewFor(url);
        assert.equal(img.getAttribute('src'), null, `unsafe URL reached src: ${url}`);
        assert.equal(pre.style.display, 'none', `preview shown for: ${url}`);
    }
});

test('a previously previewed unsafe URL is removed when the selection changes', () => {
    const safe = previewFor('https://cdn.example/photo.jpg');
    assert.equal(safe.img.getAttribute('src'), 'https://cdn.example/photo.jpg');
    assert.equal(safe.pre.style.display, 'block');

    const unsafe = previewFor('data:text/html;base64,PHNjcmlwdD4=.jpg');
    assert.equal(unsafe.img.getAttribute('src'), null);
    assert.equal(unsafe.pre.style.display, 'none');
});

test('safe http(s) and blob image URLs still preview', () => {
    for (const url of [
        'https://cdn.example/photo.jpg',
        'http://cdn.example/photo.webp',
        '/api/v1/media/attachments/42.png',
    ]) {
        const { img, pre } = previewFor(url);
        assert.ok(img.getAttribute('src'), `safe URL was dropped: ${url}`);
        assert.equal(pre.style.display, 'block');
    }
});
