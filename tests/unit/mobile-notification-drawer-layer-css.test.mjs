/**
 * Mobile notification drawer layer.
 *
 * On mobile `.notification-dropdown` (app.html, inside `.content-header`) is
 * re-anchored as a fixed, full-width drawer by
 * `body.mobile-layout .notification-dropdown`. The sticky header is itself a
 * stacking context: `z-index: var(--z-sticky)` plus its `backdrop-filter`
 * (either one suffices). A z-index on the fixed drawer therefore only ordered
 * it inside that context, and the whole header context sits below
 * `.mobile-nav` at `--z-nav`, so the bottom nav painted over the drawer's
 * lower rows whatever tier the drawer declared. `position: fixed` was also
 * resolved against the header, not the viewport.
 *
 * The fix gives the mobile drawer the shared overlay tier (`--z-overlay`,
 * between `--z-nav` and the modal tiers) and re-homes it on <body> while the
 * mobile layout is active, so that tier applies in the root stacking context.
 * The desktop popover goes back under the bell and stays an absolutely
 * positioned dropdown at `--z-dropdown`.
 *
 * Scalar CSS-text assertions plus one small happy-dom host swap - no layout
 * engine and no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const HEADER = read('../../src/css/layout/header.css');
const VARIABLES = read('../../src/css/base/variables.css');
const APP_HTML = read('../../src/app.html');

const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const plain = withoutComments(css);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS block: ${selector}`);
}

/** Numeric value of a `--z-*` token in the shared scale. */
function zToken(name) {
    const match = new RegExp(`--${name}:\\s*(\\d+)\\s*;`).exec(withoutComments(VARIABLES));
    assert.ok(match, `missing --${name} in the shared z-index scale`);
    return Number(match[1]);
}

test('the drawer starts inside the sticky header, which is a stacking context under the nav', () => {
    // The trap this guards against is real in the shipped shell: the dropdown
    // is a descendant of the header ...
    const headerAt = APP_HTML.indexOf('id="content-header"');
    const drawerAt = APP_HTML.indexOf('id="notification-dropdown"');
    assert.notEqual(headerAt, -1, 'content header exists in the shell');
    assert.ok(drawerAt > headerAt, 'the notification drawer is nested in the content header');

    // ... and the mobile header establishes a stacking context at
    // --z-sticky (backdrop-filter alone would already do it) ...
    const header = blockFor(RESPONSIVE, 'body.mobile-layout .content-header');
    assert.match(header, /position:\s*sticky\s*;/);
    assert.match(header, /z-index:\s*var\(--z-sticky\)\s*;/);
    assert.match(header, /backdrop-filter:\s*blur\(18px\)\s*;/);

    // ... while the bottom nav competes at the root one tier higher.
    const nav = blockFor(RESPONSIVE, 'body.mobile-layout .mobile-nav');
    assert.match(nav, /position:\s*fixed\s*;/);
    assert.match(nav, /z-index:\s*var\(--z-nav\)\s*;/);
    assert.ok(zToken('z-sticky') < zToken('z-nav'),
        'the header context sits below the bottom nav, so a descendant cannot outrank it');
});

test('the mobile drawer owns the overlay tier between the nav and the modals', () => {
    const drawer = blockFor(RESPONSIVE, 'body.mobile-layout .notification-dropdown');
    assert.match(drawer, /position:\s*fixed\s*;/);
    assert.match(drawer, /z-index:\s*var\(--z-overlay\)\s*;/,
        'the fixed drawer must use the shared overlay step, not a raw value');
    assert.doesNotMatch(drawer, /z-index:\s*\d+\s*;/,
        'no hand-written layer number');

    assert.ok(zToken('z-nav') < zToken('z-overlay'),
        'the drawer clears the bottom nav');
    assert.ok(zToken('z-overlay') < zToken('z-modal-backdrop'),
        'the drawer stays below the modal backdrop');
    assert.ok(zToken('z-overlay') < zToken('z-modal'),
        'the drawer stays below modals');

    // The desktop popover keeps its anchored dropdown tier; only the mobile
    // fixed drawer is lifted.
    assert.match(blockFor(HEADER, '.notification-dropdown'),
        /z-index:\s*var\(--z-dropdown\)\s*;/);
});

// Minimal shell for the host swap: the drawer starts under the bell, exactly
// like app.html. Importing the module without PLEXICHAT_NOTIFICATIONS_READY
// would arm its DOMContentLoaded init, so claim the flag first and drive the
// mount helper directly.
const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.PLEXICHAT_NOTIFICATIONS_READY = true;
document.body.innerHTML =
    '<div class="notification-bell">' +
    '<button id="notifications-btn" aria-haspopup="true" aria-expanded="false">Bell</button>' +
    '<div id="notification-dropdown" class="notification-dropdown hidden">' +
    '<div class="notification-list" id="notification-list"></div>' +
    '</div></div>';

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
const dropdown = document.getElementById('notification-dropdown');
const bell = document.querySelector('.notification-bell');

test('the mobile drawer is re-homed on <body>, and returns under the bell on desktop', () => {
    document.body.classList.add('mobile-layout');
    manager._mountNotificationDropdown(dropdown);
    assert.equal(dropdown.parentElement === document.body, true,
        'the open mobile drawer must compete at the root, outside the header context');

    document.body.classList.remove('mobile-layout');
    manager._mountNotificationDropdown(dropdown);
    assert.equal(dropdown.parentElement === bell, true,
        'the desktop popover must be anchored under the bell again');

    document.body.classList.remove('mobile-layout');
});
