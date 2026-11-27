// A11y regression: the message author name (<span>) and avatar (<div>) open
// the member profile on click, but used to be bare nodes wired only through a
// click handler. Keyboard and screen-reader users had no way to activate them.
// Both are now labelled button tab stops, and Enter / Space run through the
// exact same openProfile path as a pointer click. The profile dialog restores
// focus to its opener on close, so focus is never stranded. Assertions are
// scalar (attribute strings, captured ids, focus identity) — no DOM deep diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const MSG_SRC = new URL('../../src/js/messages.js', import.meta.url);

test('message author/avatar wiring exposes labelled keyboard buttons', async () => {
    const source = await readFile(MSG_SRC, 'utf8');
    const start = source.indexOf('const wireProfileTrigger = (selector) => {');
    const end = source.indexOf('wireProfileTrigger(".clickable-avatar");', start);
    assert.ok(start >= 0 && end > start, 'profile trigger wiring block is present');
    const block = source.slice(start, end);
    assert.match(block, /setAttribute\(\s*['"]role['"]\s*,\s*['"]button['"]\s*\)/,
        'triggers expose button semantics');
    assert.match(block, /setAttribute\(\s*['"]tabindex['"]\s*,\s*['"]0['"]\s*\)/,
        'triggers are keyboard tab stops');
    assert.match(block, /setAttribute\(\s*['"]aria-label['"]/,
        'triggers have an accessible name');
    assert.match(block, /addEventListener\(\s*['"]keydown['"]/, 'triggers handle keydown');
    assert.match(block, /openProfile\(\)/, 'key path calls the same handler as a click');
});

// messages.js is a legacy global bridge: it bails out at import unless these
// three modules are already on window. All profile calls stay inside closures,
// so a recording stub is enough to compare the keyboard and pointer paths.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = {
    currentUser: { id: 'me' },
    currentServer: { id: 'srv1' },
    currentChannel: { id: 'ch1' },
    messages: {},
};
window.AppState = globalThis.AppState;
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};

const opened = [];
window.showMemberProfile = (p) => { opened.push(String(p.user_id)); };

await import('../../src/js/messages.js');

const MESSAGE = {
    id: 'm1', channel_id: 'ch1', author_id: 'u-1',
    author_username: 'Ada', content: 'hello',
};

function setupRow() {
    const row = document.createElement('div');
    // Mirrors src/js/modules/messages/message-renderer.js: the author is a
    // <span> and the avatar a <div>, neither natively keyboard operable.
    row.className = 'message';
    row.innerHTML =
        '<div class="message-avatar clickable-avatar" data-user-id="u-1"></div>' +
        '<span class="message-author clickable-author" data-user-id="u-1">Ada</span>';
    document.body.appendChild(row);
    window.setupMessageEventHandlers(row, MESSAGE);
    return row;
}

test('Enter and Space open the profile through the same path as a click, keeping focus', () => {
    const row = setupRow();
    for (const selector of ['.clickable-author', '.clickable-avatar']) {
        const trigger = row.querySelector(selector);
        assert.ok(trigger, `${selector} is rendered`);
        assert.equal(trigger.getAttribute('role'), 'button', `${selector} exposes button semantics`);
        assert.equal(trigger.getAttribute('tabindex'), '0', `${selector} is focusable`);
        assert.ok(trigger.getAttribute('aria-label'), `${selector} has an accessible name`);

        for (const key of ['Enter', ' ']) {
            opened.length = 0;
            trigger.focus();
            trigger.dispatchEvent(new window.KeyboardEvent('keydown', {
                key, bubbles: true, cancelable: true,
            }));
            assert.deepEqual(opened, ['u-1'], `${key} on ${selector} opens the same profile as a click`);
            assert.equal(document.activeElement, trigger,
                `${key} leaves focus on the persistent opener (no stranded focus)`);
        }

        opened.length = 0;
        trigger.click();
        assert.deepEqual(opened, ['u-1'], `click on ${selector} opens the same profile`);
    }
});
