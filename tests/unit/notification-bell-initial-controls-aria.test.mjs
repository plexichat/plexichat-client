// Audit beyond the artifacts disclosure and the settings mobile menu: the
// notifications bell (#notifications-btn) is the same disclosure shape --
// a button whose announced state JS syncs (notifications.js toggles
// aria-expanded from the dropdown's hidden class on every open/close) --
// but the SHIPPED markup in src/app.html carried aria-haspopup and
// aria-expanded="false" with no aria-controls, even though the dropdown it
// controls (#notification-dropdown) sits right there in the page, hidden
// at rest. From first paint -- before notifications.js wires the bell, on
// a cached page, or with JS slow to load -- assistive tech got an expanded
// state for a disclosure with no named target. Ship aria-controls=
// "notification-dropdown" alongside the existing closed-at-rest paint so
// the shipped markup names the panel its aria-expanded describes.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const notifications = readFileSync(new URL('../../src/js/notifications.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="notifications-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function dropdownTag() {
    const m = html.match(/<div\b[^>]*\bid="notification-dropdown"[^>]*>/i);
    return m ? m[0] : '';
}

test('shipped notifications bell names the dropdown it controls', () => {
    const tag = buttonTag();
    assert.ok(tag, 'notifications-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="false"/, 'closed dropdown ships its collapsed state');
    assert.match(tag, /aria-controls="notification-dropdown"/,
        'disclosure names the dropdown it controls');
    assert.match(tag, /aria-haspopup="true"/, 'existing popup affordance is preserved');
    assert.match(tag, /aria-label="Notifications"/, 'existing accessible name is preserved');
});

test('the controlled notification dropdown exists and is hidden at rest', () => {
    const tag = dropdownTag();
    assert.ok(tag, 'notification-dropdown exists in shipped app.html');
    assert.match(tag, /class="[^"]*\bhidden\b/,
        'dropdown ships hidden, so aria-expanded=false is truthful');
});

test('JS sync path still owns aria-expanded on toggle and close', () => {
    assert.match(notifications,
        /btn\.setAttribute\('aria-expanded', String\(!hidden\)\)/,
        'toggle derives the painted state from the dropdown hidden class');
    assert.match(notifications,
        /btn\?\.setAttribute\('aria-expanded', 'false'\)/,
        'shared close helper paints the same closed state the markup ships');
});
