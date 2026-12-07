// Perf + security regression: the server-controlled bot directory lists must
// never mount one DOM node per entry. They now render a bounded, keyed window
// with spacers that preserve scroll height, while every value still flows
// through the caller's escaping helpers (same HTML/sinks as the old render).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.showElementLoading = () => {};
globalThis.confirm = () => false;
window.showToast = () => {};

globalThis.PlexiAPI = {
    async removeApprovedBot() { return {}; },
    async reviewBotRequest() { return {}; },
    async getApprovedBots() { return []; },
    async getBotRequests() { return []; },
};

await import('../../src/js/ui/bounded-list.js');
const extras = await import('../../src/js/modules/servers/parts/server-extras.js');

const BoundedList = window.BoundedList;
const XSS_NAME = '<img src=x onerror="window.__pwned=1">';
const XSS_ID = '"><img src=x onerror="window.__pwned=1">';

function makeBots(count, hostile = false) {
    const bots = [];
    for (let i = 0; i < count; i += 1) {
        bots.push({
            application_id: hostile && i === 0 ? XSS_ID : `app-${i}`,
            app_name: hostile && i === 0 ? XSS_NAME : `Bot ${i}`,
            status: i % 2 ? 'disabled' : 'active',
        });
    }
    return bots;
}

function makeRequests(count) {
    const requests = [];
    for (let i = 0; i < count; i += 1) {
        requests.push({
            id: `req-${i}`,
            application_id: `app-${i}`,
            reason: `reason ${i}`,
            status: 'pending',
        });
    }
    return requests;
}

// Mirrors the production HTML byte-for-byte so "identical visible content"
// can be asserted row by row, independent of the windowing machinery.
function expectedBotHtml(bot) {
    const statusClass = bot.status === 'disabled' ? 'status-disabled' : 'status-active';
    return '<div class="bot-item" data-app-id="' + window.escapeAttribute(String(bot.application_id)) + '">' +
        '<div class="bot-info">' +
            '<span class="bot-name">' + window.escapeHtml(bot.app_name || bot.bot_name || 'Unknown Bot') + '</span>' +
            '<span class="bot-status ' + statusClass + '">' + window.escapeHtml(bot.status || 'unknown') + '</span>' +
        '</div>' +
        '<div class="bot-actions">' +
            '<button class="btn btn-small btn-secondary remove-bot-btn">Remove</button>' +
        '</div>' +
    '</div>';
}

function normalized(node) {
    const clone = node.cloneNode(true);
    clone.removeAttribute('data-bounded-key');
    clone.removeAttribute('data-bounded-index');
    return clone.outerHTML;
}

// Parse the expected markup through the same DOM implementation so attribute
// serialization is identical on both sides of the comparison.
function expectedRow(bot) {
    const template = document.createElement('template');
    template.innerHTML = expectedBotHtml(bot);
    return template.content.firstElementChild;
}

function setupList(id, clientHeight = 600) {
    document.body.innerHTML = `<div id="${id}"></div>`;
    const list = document.getElementById(id);
    Object.defineProperty(list, 'clientHeight', { value: clientHeight, configurable: true });
    return list;
}

test('computeWindow always clamps to the hard mounted-row cap', () => {
    const options = { maxMounted: 50, estimate: 44, buffer: 20, fallbackViewportHeight: 100000 };
    const w = BoundedList.computeWindow(10000, { scrollTop: 200000, clientHeight: 100000 }, options);
    assert.equal(w.renderCount, 50);
    assert.equal(w.endIndex - w.startIndex, 50);
    assert.equal(BoundedList.shouldWindow(makeBots(50), { maxMounted: 50 }), false);
    assert.equal(BoundedList.shouldWindow(makeBots(51), { maxMounted: 50 }), true);
});

test('large bot list mounts only a bounded window; visible rows are byte-identical', () => {
    const bots = makeBots(900);
    const list = setupList('server-bots-list');
    extras.renderServerBotsList('srv-1', bots);

    const rows = [...list.querySelectorAll('.bot-item')];
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);

    const top = list.querySelector('.bounded-list-spacer-top');
    const bottom = list.querySelector('.bounded-list-spacer-bottom');
    assert.ok(top && bottom, 'both spacers preserve scroll height');
    assert.equal(parseFloat(top.style.height), 0, 'window starts at the top');
    assert.ok(parseFloat(bottom.style.height) > 0, 'off-screen rows are accounted for');

    // The mounted slice is the head of the directory in the original order,
    // with exactly the markup the full render would have produced. The cap is
    // an upper bound; a short viewport legitimately mounts fewer rows.
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(bots[index])),
            `row ${index} is byte-identical to the full render`);
    });

    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key is mounted twice');
});

test('XSS guards are intact for hostile bot names and ids', () => {
    const bots = makeBots(600, true);
    const list = setupList('server-bots-list');
    extras.renderServerBotsList('srv-1', bots);

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.ok(list.textContent.includes(XSS_NAME), 'payload survives only as text');
    assert.ok(list.innerHTML.includes('&quot;'), 'id is attribute-escaped');
    assert.equal(list.querySelector('.bot-item').dataset.appId, XSS_ID,
        'escaped attribute round-trips to the original id');
});

test('scroll swaps a keyed window, keeps the cap, and restores scroll position', async () => {
    const bots = makeBots(900);
    const list = setupList('server-bots-list');
    extras.renderServerBotsList('srv-1', bots);

    const firstNode = list.querySelector('.bot-item');
    const firstId = firstNode.dataset.appId;
    assert.ok(firstId);

    // A sub-row scroll must not rebuild the DOM (same keyed node retained).
    list.scrollTop = 20;
    list.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();
    assert.ok(list.querySelector('.bot-item') === firstNode, 'unchanged key keeps its node');

    // A large scroll moves the slice; keys stay unique and rows stay bounded.
    list.scrollTop = 12000;
    list.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();

    assert.equal(list.scrollTop, 12000, 'scroll position is restored after the swap');
    const ids = [...list.querySelectorAll('.bot-item')].map((el) => el.dataset.appId);
    assert.ok(ids.length > 0 && ids.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(ids[0], firstId, 'a different slice of the directory is mounted');
    assert.equal(new Set(ids).size, ids.length, 'no bot is mounted twice');
    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'row keys stay unique across a swap');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 2, 'spacers survive a swap');
});

test('small bot list keeps the full, identical render (no spacers, all guards)', () => {
    const bots = makeBots(3, true);
    const list = setupList('server-bots-list');
    extras.renderServerBotsList('srv-1', bots);

    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 0, 'no windowing for small lists');
    const rows = [...list.querySelectorAll('.bot-item')];
    assert.equal(rows.length, 3, 'every bot still renders');
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(bots[index])));
    });
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
});

test('bot request list is bounded too, with intact escaping', () => {
    const requests = makeRequests(700);
    requests[0] = { id: XSS_ID, application_id: XSS_ID, reason: XSS_NAME, status: 'pending' };
    const list = setupList('server-bot-requests-list');
    extras.renderBotRequestsList('srv-1', requests);

    const rows = list.querySelectorAll('.bot-request-item');
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.ok(list.querySelector('.bounded-list-spacer-top'));
    assert.ok(list.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(window.__pwned, undefined);
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
    assert.ok(list.textContent.includes(XSS_NAME), 'reason is escaped text only');
    assert.equal(list.querySelector('.bot-request-item').dataset.reqId, XSS_ID);

    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no request key is mounted twice');
});
