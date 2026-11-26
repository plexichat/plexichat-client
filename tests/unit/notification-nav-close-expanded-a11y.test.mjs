// Regression: the notifications bell is a disclosure (aria-haspopup /
// aria-expanded) for its dropdown. Clicking a notification that navigates to a
// channel hides the dropdown directly, bypassing the canonical closeDropdown()
// helper, so the bell kept announcing aria-expanded="true" while the panel was
// hidden. Scalar/attribute source assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const notifications = readFileSync(
    new URL('../../src/js/notifications.js', import.meta.url), 'utf8',
);
const appHtml = readFileSync(
    new URL('../../src/app.html', import.meta.url), 'utf8',
);

function navCloseBlock(src) {
    const m = src.match(
        /if \(this\._navigateFromNotification\(notif\)\) \{([\s\S]*?)\}\s*\n\s*this\.markRead\(id\);/,
    );
    return m ? m[1] : '';
}

test('notification bell ships an initial collapsed state in app.html', () => {
    const btn = appHtml.match(/<button\b[^>]*\bid="notifications-btn"[^>]*>/i)?.[0] || '';
    assert.ok(btn, 'expected #notifications-btn in app.html');
    assert.match(btn, /\baria-expanded="false"/,
        'the bell starts collapsed because its dropdown is hidden');
});

test('navigation close path hides the dropdown and resets bell aria-expanded', () => {
    const block = navCloseBlock(notifications);
    assert.ok(block, 'expected the notification navigation close path');
    assert.match(block, /dropdown\.classList\.add\(['"]hidden['"]\)/,
        'the dropdown must still be hidden on navigation');
    assert.match(block,
        /getElementById\(['"]notifications-btn['"]\)\??\.setAttribute\(['"]aria-expanded['"]\s*,\s*['"]false['"]\)/,
        'aria-expanded must be reset on the same navigation-close path');
});

test('canonical dropdown close also keeps aria-expanded in sync', () => {
    assert.match(notifications,
        /closeDropdown[\s\S]*?btn\?\.setAttribute\(['"]aria-expanded['"],\s*['"]false['"]\)/,
        'the shared close helper remains the source of truth for the bell state');
});
