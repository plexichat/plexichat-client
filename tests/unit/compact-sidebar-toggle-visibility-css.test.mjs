/**
 * The compact channel sidebar must keep its expand toggle reachable.
 *
 * sidebar.css hides every `.channel-header .icon-btn` while the sidebar is
 * `.compact`, and `#sidebar-toggle-btn` is one of those header icon buttons
 * (app.html). Once the rail was collapsed, the only in-app control that
 * expands it again disappeared - even though `.sidebar-toggle-btn.collapsed`
 * positions the button on the compact rail edge and flips its caret - so the
 * sidebar stayed stuck at --channel-sidebar-compact-width until the Appearance
 * setting was changed. A targeted override re-shows just the toggle; the other
 * header actions stay hidden.
 *
 * Scalar CSS/HTML-contract check: read the sources as text and assert the
 * declarations and their order. No happy-dom DOM construction, no deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/layout/sidebar.css');
const helpers = read('../../src/css/utilities/helpers.css');
const html = read('../../src/app.html');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of an exact selector. */
function ruleBody(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected a \`${selector} { ... }\` rule in sidebar.css`);
    return match[2];
}

const HIDE = '.channel-sidebar.compact .channel-header .icon-btn';
const SHOW = '.channel-sidebar.compact .channel-header .sidebar-toggle-btn';

test('the toggle is a header icon button, so the compact hide rule matches it', () => {
    const button = /<button\b[^>]*\bid="sidebar-toggle-btn"[^>]*>/.exec(html);
    assert.ok(button, 'expected #sidebar-toggle-btn in app.html');
    assert.match(button[0], /class="[^"]*\bicon-btn\b/, 'the toggle carries .icon-btn');
    assert.match(ruleBody(HIDE), /display:\s*none\s*;/, 'compact mode hides header icon buttons');
});

test('a later override shows only the toggle again in compact mode', () => {
    const hideAt = plain.indexOf(`${HIDE} {`);
    const showAt = plain.indexOf(`${SHOW} {`);
    assert.notEqual(hideAt, -1, 'the broad hide rule still exists');
    assert.notEqual(showAt, -1, 'expected a targeted toggle override');
    assert.ok(showAt > hideAt, 'the override must come after the hide rule to win');
    assert.match(ruleBody(SHOW), /display:\s*(inline-flex|flex)\s*;/, 'the toggle stays displayed');
});

test('the collapsed toggle keeps its compact-edge geometry and flipped caret', () => {
    const collapsed = ruleBody('.sidebar-toggle-btn.collapsed');
    assert.match(collapsed, /inset-inline-start:\s*[^;]+;/, 'collapsed toggle sits on the compact rail edge');
    assert.match(
        ruleBody('.sidebar-toggle-btn.collapsed svg'),
        /transform:\s*rotate\(180deg\)\s*;/,
        'collapsed toggle points the caret the other way',
    );
});

test('the .hidden helper still wins so mobile and disabled mode can hide the toggle', () => {
    assert.match(
        helpers,
        /\.hidden\s*\{\s*display:\s*none\s*!important\s*;/,
        'the override must not defeat the !important .hidden helper',
    );
});
