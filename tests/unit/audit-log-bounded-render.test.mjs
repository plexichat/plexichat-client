// Perf + security regression (render DoS): the server-controlled audit-log
// list used to mount one DOM node per entry via `entries.map(...).join('')`.
// An oversized/hostile response from getUserAuditLogs therefore grew the DOM
// without bound. The list now renders only a bounded, keyed window with spacers
// that preserve scroll height, while every value still flows through the exact
// same escaping helpers and icon lookup as the former full render.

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

const toasts = [];
window.showToast = (msg) => toasts.push(String(msg));
globalThis.showToast = window.showToast;

globalThis.AppState = { servers: [], currentServer: null, currentChannel: null };
globalThis.PlexiAPI = { getUserAuditLogs: async () => ({ entries: [] }) };

const { _renderAuditLogEntries } = await import(
    '../../src/js/features/reports.js'
);
const bounded = await import('../../src/js/ui/bounded-list.js');
const BoundedList = window.BoundedList || bounded.BoundedList;
assert.ok(BoundedList, 'bounded-list helper is installed');

const { escapeHtml, formatTimestamp } = await import(
    '../../src/js/features/utils.js'
);

const XSS_HTML = '<img src=x onerror="window.__pwned=1">';
const XSS_ACTION = '"><img src=x onerror="window.__pwned=1">';

// Local copy of the production row template, byte-for-byte, so "identical
// visible content" can be asserted row by row without going through the
// windowing machinery. Known icons come from the same own-key-only lookup.
const ICONS = {
    server_create: '<i class="ph ph-buildings"></i>',
    member_ban: '<i class="ph ph-prohibit"></i>',
};
const DEFAULT_ICON = '<i class="ph ph-clipboard"></i>';
function icon(actionType) {
    const key = typeof actionType === 'string' ? actionType : '';
    return Object.prototype.hasOwnProperty.call(ICONS, key) ? ICONS[key] : DEFAULT_ICON;
}
function expectedRowHtml(entry) {
    return `
        <div class="feature-list-item">
            <div class="feature-item-icon">${icon(entry.action_type)}</div>
            <div class="feature-item-content">
                <div class="feature-item-title">${escapeHtml(entry.action_type || 'Action')}</div>
                <div class="feature-item-meta">
                    ${entry.server_name ? escapeHtml(entry.server_name) + ' • ' : ''}
                    ${formatTimestamp(entry.created_at || entry.timestamp)}
                </div>
            </div>
        </div>
    `;
}
function expectedRow(entry) {
    const template = document.createElement('template');
    template.innerHTML = expectedRowHtml(entry);
    return template.content.firstElementChild;
}
function normalized(node) {
    const clone = node.cloneNode(true);
    clone.removeAttribute('data-bounded-key');
    clone.removeAttribute('data-bounded-index');
    return clone.outerHTML;
}

function makeEntries(count, hostile = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: `entry-${i}`,
        action_type: hostile && i === 0 ? XSS_ACTION : (i % 2 ? 'server_create' : 'member_ban'),
        server_name: hostile && i === 0 ? XSS_HTML : `Server ${i}`,
        created_at: 1718452800000 + i,
    }));
}
function makeContainer(clientHeight = 600) {
    document.body.innerHTML = '<div id="audit-logs"></div>';
    const container = document.getElementById('audit-logs');
    Object.defineProperty(container, 'clientHeight', { value: clientHeight, configurable: true });
    return container;
}

test('computeWindow still clamps to the hard mounted-row cap', () => {
    const options = { maxMounted: 50, estimate: 44, buffer: 20, fallbackViewportHeight: 100000 };
    const w = BoundedList.computeWindow(10000, { scrollTop: 200000, clientHeight: 100000 }, options);
    assert.equal(w.renderCount, 50);
    assert.equal(w.endIndex - w.startIndex, 50);
    assert.ok(w.startIndex >= 0 && w.endIndex <= 10000);
});

test('a large audit log mounts only a bounded window, with spacers', () => {
    const container = makeContainer();
    _renderAuditLogEntries(container, makeEntries(1500), container);

    const rows = container.querySelectorAll('.feature-list-item');
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);
    assert.ok(container.querySelector('.bounded-list-spacer-top'));
    assert.ok(container.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(parseFloat(container.querySelector('.bounded-list-spacer-top').style.height), 0,
        'window starts at the top');
    assert.ok(parseFloat(container.querySelector('.bounded-list-spacer-bottom').style.height) > 0,
        'off-screen entries are accounted for');

    const keys = [...container.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key is mounted twice');
});

test('mounted rows are byte-identical to the former full render', () => {
    const entries = makeEntries(900);
    const container = makeContainer();
    _renderAuditLogEntries(container, entries, container);

    const rows = [...container.querySelectorAll('.feature-list-item')];
    // The cap is an upper bound; a short viewport legitimately mounts fewer.
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(entries[index])),
            `row ${index} is byte-identical to the unwindowed render`);
    });
    assert.match(rows[0].textContent, /member_ban/);
    assert.match(rows[1].textContent, /server_create/);
    assert.match(container.textContent, /Server 0/);
});

test('small lists keep the full, identical render (no windowing, no spacers)', () => {
    const entries = makeEntries(3);
    const container = makeContainer();
    _renderAuditLogEntries(container, entries, container);

    assert.equal(container.querySelectorAll('.bounded-list-spacer').length, 0);
    const rows = [...container.querySelectorAll('.feature-list-item')];
    assert.equal(rows.length, 3, 'every entry still renders');
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(entries[index])));
    });
});

test('XSS guards are intact in the windowed render', () => {
    Object.prototype.pwnAuditIcon = XSS_HTML;
    try {
        const entries = makeEntries(600, true);
        entries[1] = { id: 'polluted', action_type: 'pwnAuditIcon', created_at: 1 };
        const container = makeContainer();
        _renderAuditLogEntries(container, entries, container);

        assert.equal(window.__pwned, undefined, 'no injected handler ran');
        assert.equal(container.querySelectorAll('img').length, 0, 'no injected <img>');
        assert.equal(container.querySelectorAll('[onerror]').length, 0, 'no injected handler');
        assert.ok(!container.innerHTML.includes('<img src=x'), 'raw markup is not in the sink');
        assert.ok(container.textContent.includes(XSS_ACTION), 'hostile action survives as text only');
        assert.ok(container.textContent.includes(XSS_HTML), 'hostile server name survives as text only');
        assert.ok(container.innerHTML.includes('&lt;img'), 'payload is escaped');
        assert.ok(container.innerHTML.includes('ph-clipboard'), 'polluted/inherited icon falls back');
    } finally {
        delete Object.prototype.pwnAuditIcon;
    }
});

test('scroll swaps a keyed window, keeps the cap, and restores scroll position', async () => {
    const container = makeContainer();
    _renderAuditLogEntries(container, makeEntries(800), container);

    const firstNode = container.querySelector('.feature-list-item');
    const firstText = firstNode.textContent;

    // A sub-row scroll must not rebuild the DOM (same keyed node retained).
    container.scrollTop = 20;
    container.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();
    assert.equal(container.querySelector('.feature-list-item'), firstNode,
        'unchanged key keeps its node');

    // A large scroll moves the slice; keys stay unique and rows stay bounded.
    container.scrollTop = 12000;
    container.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();

    assert.equal(container.scrollTop, 12000, 'scroll position is restored after the swap');
    const rows = [...container.querySelectorAll('.feature-list-item')];
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(rows[0].textContent, firstText, 'a different slice of the log is mounted');
    const keys = [...container.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key is mounted twice across a swap');
    assert.equal(container.querySelectorAll('.bounded-list-spacer').length, 2, 'spacers survive a swap');
});

test('empty and non-array responses drop window state', () => {
    let container = makeContainer();
    _renderAuditLogEntries(container, [], container);
    assert.match(container.textContent, /No audit log entries found/);
    assert.equal(container.__boundedList, undefined, 'no stale window state');

    container = makeContainer();
    _renderAuditLogEntries(container, { error: { message: 'nope' } }, container);
    assert.match(container.textContent, /No audit log entries found/);
    assert.equal(container.__boundedList, undefined, 'no stale window state');
});

test('the audit-log modal drives windowing from its scrollable .modal-content', async () => {
    PlexiAPI.getUserAuditLogs = async () => ({ entries: makeEntries(900) });
    document.body.innerHTML = '';
    const { showUserAuditLogsModal } = await import(
        '../../src/js/features/reports.js'
    );
    await showUserAuditLogsModal(null);

    const modal = document.getElementById('user-audit-logs-modal');
    const list = modal.querySelector('#user-audit-logs-list');
    const viewport = modal.querySelector('.modal-content');
    assert.ok(list.querySelectorAll('.feature-list-item').length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.equal(list.__boundedList.viewportContainer, viewport,
        'the scrollable modal body is the window viewport');
});
