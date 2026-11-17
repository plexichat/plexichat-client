// The classic scripts under public/js/ are copied verbatim into dist/js/, so
// the bytes in public/js/ are what the browser actually runs. These tests
// evaluate the shipped sources directly and pin the hardening that must stay:
//   * URL-controlled error text reaches the DOM only through textContent,
//     never as parsed markup, and is length- / control-char-bounded;
//   * every DOM write is null-safe, so a document missing an expected element
//     cannot abort the script (the same bar the shipped auth pages meet);
//   * the settings toggle never dereferences a missing sidebar/body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const shipped = (name) => readFileSync(
    new URL(`../../public/js/${name}`, import.meta.url),
    'utf8',
);

const errorSource = shipped('error-page.js');
const settingsSource = shipped('settings-page.js');

function makeWindow(url = 'https://host/error.html') {
    return new Window({ url });
}

function fireReady(win) {
    win.document.dispatchEvent(
        new win.Event('DOMContentLoaded', { bubbles: true }),
    );
}

function errorFixture(win) {
    win.document.body.innerHTML = `
        <div id="error-code"></div>
        <div id="error-title"></div>
        <p id="error-description"></p>`;
}

test('shipped error page reflects URL text through a text sink, never markup', () => {
    const payload = '</div><img src=x onerror="window.__xss=1">';
    const win = makeWindow(
        `https://host/error.html?code=404&message=${encodeURIComponent(payload)}`,
    );
    errorFixture(win);

    win.eval(errorSource);

    const codeEl = win.document.getElementById('error-code');
    const titleEl = win.document.getElementById('error-title');
    assert.equal(codeEl.textContent, '404');
    assert.equal(titleEl.textContent, payload, 'message preserved verbatim as text');
    assert.equal(titleEl.querySelector('img'), null, 'text must not become an element');
    assert.equal(win.__xss, undefined, 'no injected handler may execute');
    assert.match(win.document.title, /^Error 404 - Plexichat$/);
});

test('shipped error page bounds length and strips control characters', () => {
    const win = makeWindow(
        'https://host/error.html',
    );
    errorFixture(win);
    // \u0000 and \u007f have no place in a human-facing title; the long tail
    // must be capped so a crafted URL cannot balloon the reflected value.
    const params = new URLSearchParams();
    params.set('message', 'a\u0000b\u007fc' + 'A'.repeat(600));
    win.location.search = `?${params.toString()}`;

    win.eval(errorSource);

    const text = win.document.getElementById('error-title').textContent;
    assert.ok(!/[\u0000-\u001f\u007f]/.test(text), 'control chars must be stripped');
    assert.ok(text.startsWith('abc'), 'ordinary characters are preserved');
    assert.ok(text.length <= 512, `reflected text must be bounded, got ${text.length}`);
});

test('shipped error page survives a document without its elements', () => {
    const win = makeWindow('https://host/error.html?code=404&message=oops');
    // No fixtures: an empty document. No write may throw, but the title and
    // the known-code description that do have targets still apply.
    assert.doesNotThrow(() => win.eval(errorSource));
    assert.match(win.document.title, /^Error 404 - Plexichat$/);

    const descOnly = makeWindow('https://host/error.html?code=404');
    descOnly.document.body.innerHTML = '<p id="error-description"></p>';
    assert.doesNotThrow(() => descOnly.eval(errorSource));
    assert.match(
        descOnly.document.getElementById('error-description').textContent,
        /doesn't exist/,
        'static descriptions must still be applied when the element exists',
    );
});

test('shipped settings page toggles the sidebar and closes it on overlay click', () => {
    const win = makeWindow('https://host/settings.html');
    win.document.body.innerHTML = `
        <button id="settings-mobile-menu-btn"></button>
        <aside class="settings-sidebar"></aside>`;

    assert.doesNotThrow(() => win.eval(settingsSource));
    assert.doesNotThrow(() => fireReady(win));

    const sidebar = win.document.querySelector('.settings-sidebar');
    const overlay = win.document.querySelector('.mobile-overlay');
    assert.ok(overlay, 'a missing overlay is created');

    win.document.getElementById('settings-mobile-menu-btn').click();
    assert.ok(sidebar.classList.contains('open'), 'menu button opens the sidebar');
    assert.ok(overlay.classList.contains('active'));

    overlay.click();
    assert.ok(!sidebar.classList.contains('open'), 'overlay click closes the sidebar');
    assert.ok(!overlay.classList.contains('active'));
});

test('shipped settings page survives a document without a sidebar', () => {
    const win = makeWindow('https://host/settings.html');
    assert.doesNotThrow(() => win.eval(settingsSource));
    assert.doesNotThrow(() => fireReady(win));
    assert.equal(
        win.document.querySelector('.mobile-overlay'),
        null,
        'no dangling overlay is created when there is no sidebar',
    );
});
