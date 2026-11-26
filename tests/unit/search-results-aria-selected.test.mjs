// UX-N29 regression: message-search result options must expose aria-selected.
// The results list is a labelled listbox of options driven by a roving tab
// stop; each option therefore needs an explicit selected state so assistive
// technology can announce which result is current. Assertions are scalar
// attribute strings / activeElement identity only -- no DOM deep-diff.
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
        rows: [...document.querySelectorAll('.search-result')],
    };
}

function key(el, name) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: name, bubbles: true, cancelable: true,
    }));
}

test('every result option carries aria-selected and the active one is selected', () => {
    const { container, rows } = setup(3);
    assert.equal(container.getAttribute('role'), 'listbox');
    assert.equal(rows.length, 3);
    assert.equal(rows.every((r) => r.getAttribute('role') === 'option'), true);
    assert.equal(rows[0].getAttribute('aria-selected'), 'true', 'first option is current');
    assert.equal(rows[1].getAttribute('aria-selected'), 'false');
    assert.equal(rows[2].getAttribute('aria-selected'), 'false');
});

test('aria-selected follows the roving tab stop on arrow navigation', () => {
    const { rows } = setup(3);
    rows[0].focus();
    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement === rows[1], true, 'focus advanced');
    assert.equal(rows[0].getAttribute('aria-selected'), 'false', 'previous option deselected');
    assert.equal(rows[1].getAttribute('aria-selected'), 'true', 'new active option selected');
    key(document.activeElement, 'ArrowDown');
    assert.equal(rows[2].getAttribute('aria-selected'), 'true');
    assert.equal(rows[1].getAttribute('aria-selected'), 'false');
});

test('aria-selected stays in sync after Home/End jumps and a fresh render', () => {
    let { rows } = setup(4);
    rows[0].focus();
    key(document.activeElement, 'End');
    assert.equal(rows[3].getAttribute('aria-selected'), 'true', 'last option selected');
    assert.equal(rows[0].getAttribute('aria-selected'), 'false');
    key(document.activeElement, 'Home');
    assert.equal(rows[0].getAttribute('aria-selected'), 'true', 'first option selected again');
    ({ rows } = setup(2));
    assert.equal(rows[0].getAttribute('aria-selected'), 'true', 'fresh render resets selection');
    assert.equal(rows[1].getAttribute('aria-selected'), 'false');
});
