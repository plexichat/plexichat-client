/**
 * Notification bell dropdown: the avatar must be centered on its row.
 *
 * renderNotifications() (src/js/notifications.js) builds each row as:
 *   <div class="notification-item [unread]">
 *     <div class="notification-avatar"></div>
 *     <div class="notification-content">
 *       <div class="notification-title">...</div>
 *       <div class="notification-preview">...</div>
 *       <div class="notification-time">...</div>
 *     </div>
 *   </div>
 * `.notification-item` is a flex row; `.notification-avatar` is a definite
 * 36px box, so with the default `align-items: stretch` it kept that height but
 * sat at the cross-start of a taller (~3-line) content column. Its centre
 * then missed both the text block's centre and the unread dot pinned at
 * `top: 50%`. Center the row's items on the cross axis. Geometry-only: the
 * avatar box, content column, ellipsis, dot and scrollbar gutter stay intact.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/layout/header.css', import.meta.url)),
    'utf8',
);
const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/notifications.js', import.meta.url)),
    'utf8',
);

/** Declaration body of the first exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in layout/header.css`);
    return match[2];
}

test('renderer emits avatar plus three-line content inside each row (non-vacuity)', () => {
    assert.match(JS, /class="notification-item[^"]*"/, 'must emit .notification-item rows');
    assert.match(JS, /class="notification-avatar"/, 'rows must carry .notification-avatar');
    assert.match(JS, /class="notification-content"/, 'rows must carry .notification-content');
    for (const cls of ['notification-title', 'notification-preview', 'notification-time']) {
        assert.match(JS, new RegExp(`class="${cls}"`), `content must include .${cls}`);
    }
    const item = ruleBody(CSS, '.notification-item');
    assert.match(item, /display:\s*flex\s*;/, 'row must be a flex box');
});

test('notification row centers its avatar on the cross axis', () => {
    const item = ruleBody(CSS, '.notification-item');
    assert.match(
        item,
        /align-items:\s*center\s*;/,
        '.notification-item must declare `align-items: center` so the avatar aligns with its content',
    );
});

test('fix is geometry-only: no literals, existing row/sibling styling preserved', () => {
    const item = ruleBody(CSS, '.notification-item');
    assert.doesNotMatch(
        item,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        'alignment fix must not introduce a colour literal',
    );
    assert.match(item, /position:\s*relative\s*;/, 'dot anchor preserved');
    assert.match(item, /gap:\s*var\(--space-3\)\s*;/, 'token gap preserved');
    assert.match(item, /padding-block:\s*10px\s*;/, 'vertical row padding preserved');
    assert.match(
        item,
        /padding-inline:\s*var\(--space-3\) var\(--space-5\)\s*;/,
        'inline-end gutter padding preserved (space-5 reserves room for the unread dot)',
    );
    assert.match(ruleBody(CSS, '.notification-avatar'), /height:\s*36px\s*;/, 'avatar box preserved');
    const content = ruleBody(CSS, '.notification-content');
    assert.match(content, /flex:\s*1\b/, 'content column preserved');
    assert.match(content, /min-width:\s*0\b/, 'content wrap preserved');
    assert.match(ruleBody(CSS, '.notification-title'), /text-overflow:\s*ellipsis\b/, 'title ellipsis preserved');
    assert.match(ruleBody(CSS, '.notification-item.unread::after'), /top:\s*50%\s*;/, 'unread dot centring preserved');
    assert.match(ruleBody(CSS, '.notification-list'), /scrollbar-gutter:\s*stable\s*;/, 'gutter fix preserved');
});
