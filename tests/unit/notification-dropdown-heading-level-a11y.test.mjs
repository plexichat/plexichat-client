// Accessibility regression (WCAG 1.3.1 / 2.4.6): the notification bell
// dropdown is an overlay panel whose visible title was an <h4>. On the chat
// page the only heading before it is the page <h1> (#content-title), so the
// outline skipped h1 -> h4; every other in-app overlay/dialog title is an h2.
// Promote the dropdown title to h2 and retarget its CSS so appearance is
// unchanged. Assertions are scalar/source only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/app.html', import.meta.url);
const CSS_URL = new URL('../../src/css/layout/header.css', import.meta.url);

function html() { return readFileSync(HTML_URL, 'utf8'); }
function css() {
    return readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

function dropdownHeaderMarkup() {
    const src = html();
    const start = src.indexOf('id="notification-dropdown"');
    assert.ok(start >= 0, 'app.html must define the notification bell dropdown');
    const end = src.indexOf('id="notification-list"', start);
    assert.ok(end > start, 'dropdown header markup must be bounded');
    return src.slice(start, end);
}

test('notification dropdown stays a hidden-by-default ARIA overlay panel', () => {
    const tag = html().match(/<div[^>]*id="notification-dropdown"[^>]*>/);
    assert.ok(tag, 'notification dropdown element must exist');
    assert.match(tag[0], /class="notification-dropdown hidden"/,
        'panel keeps its hidden-by-default class');
});

test('notification dropdown title is an h2, not a level-skipping h4', () => {
    const markup = dropdownHeaderMarkup();
    assert.match(markup, /<h2>Notifications<\/h2>/, 'visible title must be an h2');
    assert.doesNotMatch(markup, /<h4\b/, 'no h4 heading may remain in the dropdown header');
    assert.doesNotMatch(html(), /<h4>Notifications<\/h4>/,
        'bare h4 title must not remain anywhere in app.html');
});

test('h2 matches the overlay-title convention without CSS retargeting', () => {
    const src = html();
    assert.match(src, /<h2 id="channel-modal-title">Create Channel<\/h2>/,
        'sibling in-app dialog title is an h2');
    const styles = css();
    assert.match(styles, /\.notification-header h2\s*\{/,
        'header styles must target h2 so appearance is unchanged');
    assert.doesNotMatch(styles, /\.notification-header h4\s*\{/,
        'stale h4 selector must not remain');
});
