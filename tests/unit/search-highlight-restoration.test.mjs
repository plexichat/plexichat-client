// Usability regression: a message-search result must actually SHOW the matched
// term highlighted. The renderer escapes the server's `highlight` HTML and
// restores only literal <mark> tags, then routes the finished row through the
// shared message sanitizer. If that sanitizer's allowlist omits `mark`, it drops
// the element *with its subtree* — deleting the matched text from the snippet
// along with the tag. The result is a snippet with a hole where the hit was.
//
// Assertions are deliberately scalar/boolean only (no happy-dom deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'chan-1' },
    currentServer: null,
    messages: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-ui.js');

function renderHighlight(highlight) {
    // A prior assertion may have thrown before its cleanup ran; start clean.
    document.querySelectorAll('#search-results').forEach((el) => el.remove());
    const container = document.createElement('div');
    container.id = 'search-results';
    document.body.appendChild(container);
    window.MessageUI.renderSearchResults([{
        id: 'msg-1',
        channel_id: 'chan-1',
        author_username: 'Ada',
        content: 'ignored when highlight is present',
        highlight,
        created_at: 1718452800000,
    }]);
    return container;
}

test('matched term inside <mark> survives sanitation and stays visible', () => {
    const container = renderHighlight('We met at the <mark>rendezvous</mark> point.');
    const content = container.querySelector('.search-content');
    assert.equal(content.querySelectorAll('mark').length, 1,
        'the highlight wrapper must survive the sanitizer');
    assert.equal(content.textContent.includes('rendezvous'), true,
        'the matched text inside the mark must not be deleted with the tag');
    container.remove();
});

test('restoring <mark> does not reintroduce injected attributes or markup', () => {
    const container = renderHighlight(
        'We met at the <mark>rendezvous</mark> point. <img src=x onerror="window.__pwned=1">',
    );
    assert.equal(container.querySelector('.search-content').textContent.includes('rendezvous'), true,
        'the matched term must still be visible after sanitization');
    assert.equal(container.querySelectorAll('[onerror]').length, 0,
        'no injected event-handler attribute may become live');
    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    container.remove();
});

test('search highlight uses a theme-aware ink with adequate contrast', () => {
    const css = readFileSync(new URL('../../src/css/features/voice.css', import.meta.url), 'utf8');
    const at = css.indexOf('.search-highlight {');
    assert.equal(at !== -1, true, '.search-highlight rule must exist');
    const body = css.slice(at, css.indexOf('}', at));
    assert.match(body, /color:\s*var\(--text-primary\)/,
        'highlighted text must use the theme-aware foreground ink');
    assert.doesNotMatch(body, /color:\s*var\(--bg-primary\)/,
        'the old dark-on-warning pair failed WCAG AA in the light theme');
});
