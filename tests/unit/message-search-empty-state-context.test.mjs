// Usability regression: a zero-result message search painted one terse line,
// "No messages found.", with no query, no hint and no way out. A user could
// not tell an empty channel from a query that was too narrow, and a query
// built out of filters (from:/in:/has:/...) looked exactly like a plain text
// miss. The empty state now echoes the query, names the filtered case, keeps
// the plain fallback when there is no readable query, and offers a Clear
// search action. Scalar/boolean assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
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

function setup(inputValue = '') {
    document.body.innerHTML = `
        <div id="search-modal" class="modal">
            <input id="search-input" type="text">
            <button type="button" id="search-clear" hidden>&times;</button>
            <div id="search-results"></div>
        </div>`;
    const input = document.getElementById('search-input');
    input.value = inputValue;
    window.MessageUI.renderSearchResults([]);
    return {
        container: document.getElementById('search-results'),
        input,
        clearBtn: document.getElementById('search-clear'),
        clearAction: () => document.querySelector('[data-search-empty-clear]'),
    };
}

test('empty results echo the query and offer a clear action', () => {
    const { container, input, clearAction } = setup('alice');
    assert.match(container.textContent, /No messages found for “alice”/,
        'the query is echoed so the miss is attributable');
    assert.match(container.textContent, /shorter phrase|wider scope/i,
        'the state suggests how to widen the search');
    const action = clearAction();
    assert.equal(action?.tagName, 'BUTTON', 'a Clear search action is offered');
    action.click();
    assert.equal(input.value, '', 'the action empties the search field');
    assert.equal(document.activeElement === input, true,
        'focus lands on the search field, not the detached action');
});

test('filter-only queries are named as a filter miss, not a plain miss', () => {
    const { container } = setup('from:alice has:image');
    assert.match(container.textContent, /No messages match these filters/);
    assert.match(container.textContent, /remove a filter|widen the scope/i);
    assert.doesNotMatch(container.textContent, /No messages found for/,
        'the filtered case is distinguished from the plain query miss');
});

test('the modal clear path is reused when it is available', () => {
    const { input, clearBtn, clearAction } = setup('alice');
    let clicks = 0;
    clearBtn.hidden = false;
    clearBtn.addEventListener('click', () => { clicks += 1; });
    clearAction().click();
    assert.equal(input.value, '');
    assert.equal(clicks, 1, 'the existing clear handler owns the reset');
});

test('no readable query keeps the plain fallback (non-vacuity)', () => {
    const { container, clearAction } = setup('');
    assert.equal(container.textContent.trim(), 'No messages found.');
    assert.equal(clearAction(), null, 'no clear action without a query');
});

test('the echoed query stays inert text', () => {
    const payload = '<img src=x onerror="window.__pwned=1">';
    const { container } = setup(payload);
    assert.equal(container.querySelector('img'), null, 'no injected element');
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.ok(container.textContent.includes(payload), 'the payload survives as text');
});
