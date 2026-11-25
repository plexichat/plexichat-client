// Usability regression: message-search result rows must be a keyboard-navigable
// composite widget, not click-only divs. Roving tabindex makes the list one tab
// stop, Up/Down/Home/End move between rows, Enter/Space activates, and Escape
// returns focus to the search input. Assertions are scalar/boolean only
// (attribute strings, activeElement identity, spy calls) -- no DOM deep-diff.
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
window.PlexiAPI = {};

await import('../../src/js/modules/messages/message-ui.js');
const { announceSearchResults } = await import('../../src/js/modules/messages/search-live-status.js');

function setup(count = 3) {
    document.body.innerHTML = `
        <div id="search-modal" class="modal">
            <input id="search-input" type="text">
            <div id="search-suggestions" class="search-suggestions"></div>
            <div id="search-results"></div>
        </div>`;
    const messages = Array.from({ length: count }, (_, i) => ({
        id: `msg-${i}`,
        channel_id: 'chan-1',
        author_username: `Author ${i}`,
        content: `body ${i}`,
        created_at: 1718452800000,
    }));
    window.MessageUI.renderSearchResults(messages);
    return {
        container: document.getElementById('search-results'),
        input: document.getElementById('search-input'),
        rows: [...document.querySelectorAll('.search-result')],
    };
}

function key(el, name) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: name, bubbles: true, cancelable: true,
    }));
}

test('result rows are one tab stop in a labelled listbox of options', () => {
    const { container, rows } = setup(3);
    assert.equal(container.getAttribute('role'), 'listbox');
    assert.equal(container.getAttribute('aria-label'), 'Search results');
    assert.equal(rows.length, 3);
    assert.equal(rows[0].getAttribute('tabindex'), '0', 'first row reachable by Tab');
    assert.equal(rows[1].getAttribute('tabindex'), '-1');
    assert.equal(rows[2].getAttribute('tabindex'), '-1');
    assert.equal(rows.every((r) => r.getAttribute('role') === 'option'), true);
});

test('arrow keys move between results and wrap at both ends', () => {
    const { rows } = setup(3);
    rows[0].focus();
    assert.equal(document.activeElement === rows[0], true, 'precondition');
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement === rows[1], true, 'ArrowDown advances');
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement === rows[2], true);
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement === rows[0], true, 'wraps to first');
    key(document.activeElement, 'ArrowUp');
    assert.equal(document.activeElement === rows[2], true, 'wraps to last');
});

test('Home and End jump to the first and last result', () => {
    const { rows } = setup(4);
    rows[0].focus();
    key(document.activeElement, 'End');
    assert.equal(document.activeElement === rows[3], true);
    key(document.activeElement, 'Home');
    assert.equal(document.activeElement === rows[0], true);
});

test('Enter activates the focused result and jumps to its message', async () => {
    let jumped = null;
    window.scrollToMessage = (id) => { jumped = id; };
    const { rows } = setup(2);
    rows[0].focus();
    key(document.activeElement, 'Enter');
    assert.equal(document.getElementById('search-modal').classList.contains('hidden'), true,
        'activation hides the search modal');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(jumped, 'msg-0', 'activation scrolls to the selected message');
});

test('Escape on a result returns focus to the input and dismisses suggestions', () => {
    const { rows, input } = setup(2);
    const sugg = document.getElementById('search-suggestions');
    sugg.classList.remove('hidden');
    rows[1].focus();
    key(document.activeElement, 'Escape');
    assert.equal(document.activeElement === input, true, 'focus returns to the search input');
    assert.equal(sugg.classList.contains('hidden'), true, 'suggestions dismissed');
});

test('Tab is not intercepted, so focus can leave the result list', () => {
    const { rows } = setup(2);
    rows[0].focus();
    const event = new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    rows[0].dispatchEvent(event);
    assert.equal(event.defaultPrevented, false, 'no focus trap');
});

test('empty state is readable and drops listbox semantics', () => {
    document.body.innerHTML = '<div id="search-results"></div>';
    window.MessageUI.renderSearchResults([]);
    const container = document.getElementById('search-results');
    assert.equal(container.textContent.includes('No messages found.'), true);
    assert.equal(container.hasAttribute('role'), false);
});

test('result count is announced politely', () => {
    setup(2);
    announceSearchResults(2);
    const region = document.getElementById('search-results-live-region');
    assert.equal(region?.getAttribute('aria-live'), 'polite');
    assert.equal(region?.getAttribute('role'), 'status');
    assert.equal(region?.textContent, '2 results');
});

test('loading state toggles aria-busy on the results container', () => {
    const src = readFileSync(
        new URL('../../src/js/modules/messages/message-ui.js', import.meta.url),
        'utf8',
    );
    assert.equal(/setAttribute\(['"]aria-busy['"]\s*,\s*['"]true['"]\)/.test(src), true);
    assert.equal(/setAttribute\(['"]aria-busy['"]\s*,\s*['"]false['"]\)/.test(src), true);
});
