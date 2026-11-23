/**
 * The "Report Content" modal previews the selected attachment in a bare
 * <img id="report-preview-img">. The image is the actual content a moderator
 * is being asked to review - it is not decorative - yet the rendered tag had
 * no `alt` attribute at all, and its stylesheet frame had no placeholder
 * fill. A slow or failed attachment load therefore produced an unlabelled,
 * empty bordered box for both sighted and assistive-tech users.
 *
 * Scalar contract check only: the rendered alt must be non-empty and
 * descriptive, and the frame CSS must use a design-token placeholder
 * background. No DOM deep-diffing, no live-node formatting.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = window.MessageUI;

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'components', 'modals-deferred.css'),
    'utf8',
);

/** Declaration body of the `#report-preview-img` rule. */
function previewFrameRule(source) {
    const match = /#report-preview-img\s*\{([\s\S]*?)\}/.exec(source);
    assert.ok(match, 'expected an `#report-preview-img` rule in modals-deferred.css');
    return match[1];
}

function renderPreviewImage() {
    document.body.innerHTML = '';
    MessageUI.showReportContentModal({
        id: 'm1',
        author_id: 'u1',
        attachments: [{
            hash: 'abc',
            url: '/api/v1/media/attachments/abc.png',
            filename: 'photo.png',
        }],
    });
    const img = document.getElementById('report-preview-img');
    assert.ok(img !== null, 'the report preview image is rendered');
    return img;
}

test('report attachment preview has a descriptive alt attribute', () => {
    const img = renderPreviewImage();
    const alt = img.getAttribute('alt') || '';
    assert.equal(alt.trim().length > 0, true, 'the previewed attachment must expose alt text');
    assert.equal(/preview|attachment|image|photo/i.test(alt), true, 'alt should describe the preview');
});

test('report attachment preview frame has a token-backed placeholder background', () => {
    const rule = previewFrameRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-[a-z]+\)\s*;/,
        'the preview frame needs a token-backed placeholder fill for slow/failed images',
    );
    assert.doesNotMatch(
        rule,
        /background[^;]*#(?:[0-9a-f]{3,8})\b|background[^;]*oklch\(|background[^;]*rgb\(/i,
        'the placeholder must use a design token, not a hard-coded colour',
    );
});
