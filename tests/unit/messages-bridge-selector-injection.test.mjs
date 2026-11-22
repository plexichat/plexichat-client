// Regression: the messages.js bridge looked up message rows by interpolating
// an untrusted gateway/REST id into `[data-message-id="..."]`. When the
// replaceable window.escapeCssSelector bridge was absent it used the raw id,
// so `x"],[data-message-id="victim` widened the selector into a two-element
// list (hitting an unrelated row) or threw a SyntaxError and aborted the
// delete/edit flow. The lookup now compares the attribute value as data and
// never builds a selector from the id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// No escapeCssSelector bridge on purpose — the lookup must not depend on it.
delete window.escapeCssSelector;

// The bridge IIFE bails out unless these modules are present.
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};
await import('../../src/js/messages.js');

const findMessageElement = window.findMessageElement;
const HOSTILE_ID = 'x"],[data-message-id="victim';
const RAW_INJECTION = '"],[data-message-id="';

function captureLookups(fn) {
    const realAll = document.querySelectorAll;
    const realOne = document.querySelector;
    const seen = [];
    document.querySelectorAll = (sel) => { seen.push(String(sel)); return realAll.call(document, sel); };
    document.querySelector = (sel) => { seen.push(String(sel)); return realOne.call(document, sel); };
    try {
        return { result: fn(), seen };
    } finally {
        document.querySelectorAll = realAll;
        document.querySelector = realOne;
    }
}

test('a hostile id resolves only to its own row, never a widened selector', () => {
    document.body.innerHTML = '';
    const victim = document.createElement('div');
    victim.dataset.messageId = 'victim';
    const attacker = document.createElement('div');
    attacker.dataset.messageId = HOSTILE_ID;
    document.body.append(victim, attacker);

    const { result, seen } = captureLookups(() => findMessageElement(HOSTILE_ID));
    assert.equal(result, attacker, 'the unrelated row must not be returned');
    assert.ok(seen.length > 0, 'a lookup was performed');
    assert.ok(
        seen.every((sel) => !sel.includes(RAW_INJECTION)),
        `id bytes leaked into a selector: ${seen.join(' | ')}`,
    );
});

test('lookup still finds ordinary ids and tolerates missing/undefined ids', () => {
    document.body.innerHTML = '';
    const row = document.createElement('div');
    row.dataset.messageId = 'm-42';
    document.body.appendChild(row);

    assert.equal(findMessageElement('m-42'), row);
    assert.equal(findMessageElement(42), null);
    assert.equal(findMessageElement(undefined), null);
    assert.equal(findMessageElement(null), null);
    assert.equal(findMessageElement(''), null);
});
