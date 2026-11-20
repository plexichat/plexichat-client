// Perf + security regression for the scheduled-message modal list.
//
// The list used to mount one `.feature-list-item` (and one click listener) per
// server-controlled scheduled message. A hostile or merely large response made
// opening the modal a DOM/CPU DoS. It now renders a bounded, keyed window with
// spacers that preserve scroll height. The row template is byte-for-byte the
// old one and still uses the module's *statically imported* escapers, so the
// XSS guards and visible content are unchanged; only the mounted node count is
// capped.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
// Deliberately clobber the mutable window bridges with identity functions.
// The renderer must use its static imports, so these must never affect output.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;
globalThis.AppState = { currentChannel: { id: 'chan-1' } };
window.AppState = globalThis.AppState;

let messages = [];
let cancelled = [];
globalThis.PlexiAPI = {
    async listScheduledMessages() {
        return { scheduled_messages: messages };
    },
    async cancelScheduledMessage(id) {
        cancelled.push(String(id));
        messages = messages.filter((m) => String(m.id) !== String(id));
        return {};
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/ui/bounded-list.js');
const scheduled = await import('../../src/js/features/scheduled.js');
const { formatTimestamp } = await import('../../src/js/features/utils.js');

const BoundedList = window.BoundedList;
const XSS_BODY = '<img src=x onerror="window.__pwned=1">PWNED';
const XSS_ID = '"><img src=x onerror="window.__pwned=1">';

function makeMessages(count, hostileIndex = -1) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
        out.push({
            id: i === hostileIndex ? XSS_ID : `sched-${i}`,
            content: i === hostileIndex ? XSS_BODY : `Message ${i}`,
            scheduled_at: 1718452800000 + i * 1000,
        });
    }
    return out;
}

// Mirrors the production row template byte-for-byte with the same static
// escapers, so "identical visible content" can be asserted independently of
// the BoundedList machinery.
function expectedRowHtml(msg) {
    const safeId = sanitize.escapeAttribute(String(msg.id));
    // Same literal (including whitespace) as the production createItem template.
    return `
            <div class="feature-list-item" data-scheduled-id="${safeId}">
                <div class="feature-item-icon"><i class="ph ph-clock"></i></div>
                <div class="feature-item-content">
                    <div class="feature-item-title">${sanitize.escapeHtml((msg.content || '').substring(0, 80))}</div>
                    <div class="feature-item-meta">Scheduled for: ${formatTimestamp(msg.scheduled_at)}</div>
                </div>
                <button class="icon-btn feature-item-remove" data-scheduled-id="${safeId}" title="Cancel scheduled message" aria-label="Cancel scheduled message">&times;</button>
            </div>
        `;
}

function normalized(node) {
    const clone = node.cloneNode(true);
    clone.removeAttribute('data-bounded-key');
    clone.removeAttribute('data-bounded-index');
    return clone.outerHTML;
}

function expectedRow(msg) {
    const template = document.createElement('template');
    template.innerHTML = expectedRowHtml(msg);
    return template.content.firstElementChild;
}

async function render(count, hostileIndex = -1) {
    document.body.innerHTML = '';
    messages = makeMessages(count, hostileIndex);
    cancelled = [];
    await scheduled.showScheduledMessagesModal();
    return document.getElementById('scheduled-messages-list');
}

function flush() {
    return new Promise((resolve) => setImmediate(resolve));
}

test('large scheduled list mounts only a bounded window (measured node counts)', async (t) => {
    const list = await render(900);
    const rows = list.querySelectorAll('.feature-list-item');
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);

    // Before: the old full render mounted every row. After: only the window
    // plus two spacers. Count both against the same DOM implementation.
    const beforeHost = document.createElement('div');
    beforeHost.innerHTML = messages.map(expectedRowHtml).join('');
    const beforeNodes = beforeHost.querySelectorAll('*').length;
    const afterNodes = list.querySelectorAll('*').length;
    t.diagnostic(`mounted element nodes: before=${beforeNodes} after=${afterNodes} rows=${rows.length}`);
    assert.equal(beforeNodes, messages.length * 7, 'old render mounted seven nodes per message');
    assert.ok(afterNodes < beforeNodes / 2, 'windowing cuts mounted nodes by more than half');

    const top = list.querySelector('.bounded-list-spacer-top');
    const bottom = list.querySelector('.bounded-list-spacer-bottom');
    assert.ok(top && bottom, 'both spacers preserve the full scroll height');
    assert.equal(parseFloat(top.style.height), 0, 'window starts at the top');
    assert.ok(parseFloat(bottom.style.height) > 0, 'off-screen rows are accounted for');

    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key is mounted twice');
});

test('mounted rows are byte-identical to the old full render', async () => {
    const list = await render(900);
    const rows = [...list.querySelectorAll('.feature-list-item')];
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(messages[index])),
            `row ${index} matches the full render exactly`);
    });
    assert.match(rows[0].querySelector('.feature-item-meta').textContent, /^Scheduled for: /);
});

test('small list keeps the full render with no spacers', async () => {
    const list = await render(3);
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 0,
        'no windowing for short lists');
    const rows = [...list.querySelectorAll('.feature-list-item')];
    assert.equal(rows.length, 3, 'every message still renders');
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(messages[index])));
    });
});

test('XSS guards survive clobbered escape bridges', async () => {
    const list = await render(600, 0);
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected attribute');
    assert.ok(list.textContent.includes(XSS_BODY), 'hostile body survives as literal text');

    const row = list.querySelector('.feature-list-item');
    assert.equal(row.getAttribute('data-pwned'), null, 'id cannot break out of the attribute');
    assert.equal(row.dataset.scheduledId, XSS_ID, 'escaped id round-trips to the original');
    const remove = row.querySelector('.feature-item-remove');
    assert.equal(remove.getAttribute('data-pwned'), null, 'remove button attribute is intact');
    assert.equal(remove.dataset.scheduledId, XSS_ID);
});

test('scroll swaps a keyed window and restores scrollTop', async () => {
    const list = await render(900);
    const firstNode = list.querySelector('.feature-list-item');
    const firstId = firstNode.dataset.scheduledId;

    // A sub-row scroll must not rebuild the DOM: the same keyed node survives.
    list.scrollTop = 20;
    list.dispatchEvent(new window.Event('scroll'));
    await flush();
    assert.equal(list.querySelector('.feature-list-item'), firstNode,
        'unchanged window keeps its exact node');

    // A large scroll moves the slice; keys stay unique and the cap holds.
    list.scrollTop = 20000;
    list.dispatchEvent(new window.Event('scroll'));
    await flush();

    assert.equal(list.scrollTop, 20000, 'scroll position is restored after the swap');
    const rows = [...list.querySelectorAll('.feature-list-item')];
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(rows[0], firstNode, 'a different slice is mounted');
    assert.notEqual(rows[0].dataset.scheduledId, firstId);
    const ids = rows.map((el) => el.dataset.scheduledId);
    assert.equal(new Set(ids).size, ids.length, 'no message is mounted twice');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 2, 'spacers survive the swap');
});

test('cancel click delegates across the window and trims the model', async () => {
    const list = await render(900);
    const remove = list.querySelector('.feature-item-remove');
    remove.click();
    await flush();

    assert.deepEqual(cancelled, ['sched-0'], 'cancel called with the row id');
    assert.equal(list.querySelector('.feature-list-item').dataset.scheduledId, 'sched-1',
        'the removed row is gone and the next message took its place');
    const rows = list.querySelectorAll('.feature-list-item');
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        'the rebuilt window stays bounded after a removal');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 2);
});
