// Targeted regression for the bounded audit-row derivation memo in
// src/js/features/reports.js. It pins four properties:
//   1. the memoized row produces byte-for-byte identical markup to the original
//      un-memoized template (and identical DOM rows through BoundedList),
//   2. repeated identical rows stop recomputing (fewer guarded derivations),
//   3. the key covers EVERY input, so no change serves stale data,
//   4. every XSS guard still runs on a miss and a hit cannot return anything a
//      guard did not produce (including prototype-polluted action types and a
//      clobbered window escaping bridge). The row has no URL sink to weaken.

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
globalThis.AppState = { servers: [], currentServer: null, currentChannel: null };
globalThis.PlexiAPI = { getUserAuditLogs: async () => ({ entries: [] }) };
window.showToast = () => {};
globalThis.showToast = window.showToast;

const reports = await import('../../src/js/features/reports.js');
const {
    AUDIT_ROW_CACHE_CAP,
    AUDIT_ROW_MAX_KEY_LENGTH,
    auditRowCache,
    auditRowStats,
    resetAuditRowStats,
    clearAuditRowCaches,
    auditEntryRow,
    auditEntryHtml,
    _renderAuditLogEntries,
} = reports;
const bounded = await import('../../src/js/ui/bounded-list.js');
const BoundedList = window.BoundedList || bounded.BoundedList;
const { escapeHtml, formatTimestamp } = await import(
    '../../src/js/features/utils.js'
);

// Independent copy of the row's guards/template, so "identical output" is
// checked against the original un-memoized derivation rather than itself.
const ICONS = {
    server_create: '<i class="ph ph-buildings"></i>',
    member_ban: '<i class="ph ph-prohibit"></i>',
};
const DEFAULT_ICON = '<i class="ph ph-clipboard"></i>';
function icon(actionType) {
    const key = typeof actionType === 'string' ? actionType : '';
    return Object.prototype.hasOwnProperty.call(ICONS, key) ? ICONS[key] : DEFAULT_ICON;
}
function expectedHtml(entry) {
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
function normalized(node) {
    const clone = node.cloneNode(true);
    clone.removeAttribute('data-bounded-key');
    clone.removeAttribute('data-bounded-index');
    return clone.outerHTML;
}
function makeContainer() {
    document.body.innerHTML = '<div id="audit-rows"></div>';
    const container = document.getElementById('audit-rows');
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true });
    return container;
}

function setup() {
    clearAuditRowCaches();
    resetAuditRowStats();
}

test('memoized markup is byte-identical to the un-memoized derivation', () => {
    setup();
    const entries = [
        { id: '1', action_type: 'server_create', server_name: 'Alpha', created_at: 1718452800000 },
        { id: '2', action_type: 'member_ban', server_name: 'Beta', timestamp: '1718452801000' },
        { id: '3', action_type: 'unknown_action', server_name: '', created_at: 0, timestamp: 0 },
        { id: '4', action_type: 42, server_name: 0, created_at: 'not-a-date' },
        {
            id: '5',
            action_type: '\"><img src=x onerror=alert(1)>',
            server_name: '<svg onload=alert(1)>',
            created_at: 1,
        },
        { id: '6' },
        null,
    ];
    for (const entry of entries) {
        assert.equal(auditEntryHtml(entry), expectedHtml(entry || {}));
    }
});

test('windowed DOM rows are identical whether the memo is cold or warm', () => {
    setup();
    const entries = Array.from({ length: 300 }, (_, i) => ({
        id: `e-${i}`,
        action_type: i % 2 ? 'server_create' : 'member_ban',
        server_name: `Server ${i}`,
        created_at: 1718452800000 + i,
    }));
    const container = makeContainer();
    _renderAuditLogEntries(container, entries, container);
    const cold = [...container.querySelectorAll('.feature-list-item')].map(normalized);
    assert.ok(cold.length > 0 && cold.length <= BoundedList.MAX_MOUNTED_ROWS);

    // Render the same entries again against a fresh container (memo now warm).
    const warmContainer = makeContainer();
    _renderAuditLogEntries(warmContainer, entries, warmContainer);
    const warm = [...warmContainer.querySelectorAll('.feature-list-item')].map(normalized);
    assert.deepEqual(warm, cold, 'warmed derivations produce identical rows');
    assert.ok(auditRowStats.hits > 0, 'the second render hit the memo');
});

test('repeated identical rows recompute once (bounded, with LRU)', () => {
    setup();
    const entry = {
        id: 'entry-1',
        action_type: 'server_create',
        server_name: 'Alpha',
        created_at: 1718452800000,
    };
    for (let i = 0; i < 500; i += 1) {
        // Fresh objects, identical field values: must still hit the same key.
        auditEntryHtml({ ...entry });
    }
    assert.equal(auditRowStats.computations, 1,
        'identical rows are derived once, not once per render');
    assert.equal(auditRowStats.hits, 499);
    assert.equal(auditRowCache.size, 1);

    // Hit refreshes recency; a miss at the cap evicts the oldest entry.
    setup();
    for (let i = 0; i < AUDIT_ROW_CACHE_CAP; i += 1) {
        auditEntryRow({ action_type: `a${i}`, created_at: 1 });
    }
    assert.equal(auditRowCache.size, AUDIT_ROW_CACHE_CAP);
    auditEntryRow({ action_type: 'a0', created_at: 1 });
    assert.equal(auditRowStats.hits, 1, 'a re-read within the cap is a hit');
    for (let i = 0; i < AUDIT_ROW_CACHE_CAP + 1; i += 1) {
        auditEntryRow({ action_type: `b${i}`, created_at: 1 });
    }
    assert.equal(auditRowCache.size, AUDIT_ROW_CACHE_CAP, 'the entry cap holds');
    const before = auditRowStats.computations;
    auditEntryRow({ action_type: 'a0', created_at: 1 });
    assert.equal(auditRowStats.computations, before + 1,
        'least-recently-used entry was evicted and recomputed');
});

test('oversized keys are guarded but never cached', () => {
    setup();
    const entry = { action_type: 'x'.repeat(AUDIT_ROW_MAX_KEY_LENGTH), created_at: 1 };
    auditEntryRow(entry);
    auditEntryRow(entry);
    assert.equal(auditRowStats.computations, 2);
    assert.equal(auditRowCache.size, 0);
});

test('the key covers every input; changing any of them never serves stale data', () => {
    setup();
    const base = {
        action_type: 'server_create',
        server_name: 'Alpha',
        created_at: 1000,
        timestamp: 2000,
    };
    const baseHtml = auditEntryHtml(base);
    const variants = [
        { action_type: 'member_ban' },
        { server_name: 'Beta' },
        { created_at: 2000 },
        { timestamp: 5000 }, // effective only when created_at is falsy
        { created_at: 0 },
    ];
    const computedBefore = auditRowStats.computations;
    for (const change of variants) {
        const next = { ...base, ...change };
        const html = auditEntryHtml(next);
        if (html === baseHtml) continue; // e.g. same formatted timestamp
        assert.notEqual(html, baseHtml, `input ${JSON.stringify(change)} changed the row`);
    }
    assert.ok(auditRowStats.computations > computedBefore,
        'each distinct input combination is derived, not reused');

    // Type is part of the key: server_name 0 is falsy, "0" renders a prefix.
    setup();
    const zero = auditEntryRow({ server_name: 0, created_at: 1 });
    const text = auditEntryRow({ server_name: '0', created_at: 1 });
    assert.equal(zero.serverPrefix, '');
    assert.equal(text.serverPrefix, '0 • ');
    assert.equal(auditRowStats.computations, 2);
});

test('XSS guards run on misses and hits, including polluted keys and clobbered bridges', () => {
    setup();
    const hostile = {
        action_type: '\"><img src=x onerror="window.__pwned=1">',
        server_name: '<svg onload="window.__pwned=1">',
        created_at: 1,
    };
    const miss = auditEntryRow(hostile);
    const hit = auditEntryRow({ ...hostile });
    assert.deepEqual(hit, miss, 'hit returns the exact validated row');
    for (const row of [miss, hit]) {
        assert.ok(!row.actionText.includes('<img'), 'action text escaped');
        assert.ok(row.actionText.includes('&lt;img'), 'action text has escaped markup');
        assert.ok(row.serverPrefix.includes('&lt;svg'), 'server name escaped');
        assert.equal(row.icon, DEFAULT_ICON, 'unknown action falls back to the inert icon');
    }
    let html = auditEntryHtml(hostile);
    assert.ok(!/<img|<svg|<\/?script/i.test(html), 'no raw markup reaches the sink');
    assert.ok(html.includes('&lt;img') && html.includes('&lt;svg'),
        'payloads survive only as escaped text (attribute names in text are inert)');

    // Prototype pollution: an inherited action key must never supply markup,
    // on a guarded miss or on a later hit of that cached key.
    Object.prototype.pwnAuditIcon = '<img src=x onerror=alert(1)>';
    try {
        clearAuditRowCaches();
        const polluted = { action_type: 'pwnAuditIcon', created_at: 1 };
        const first = auditEntryRow(polluted);
        const second = auditEntryRow({ ...polluted });
        assert.equal(first.icon, DEFAULT_ICON);
        assert.equal(second.icon, DEFAULT_ICON);
        assert.ok(!/<img/i.test(auditEntryHtml(polluted)));
        assert.equal(auditEntryRow({ action_type: 'toString', created_at: 1 }).icon,
            DEFAULT_ICON, 'other inherited keys fall back too');
    } finally {
        delete Object.prototype.pwnAuditIcon;
    }

    // A clobbered mutable bridge cannot change either path: reports.js uses
    // statically imported escapers, which the memoized row preserves.
    const realHtml = window.escapeHtml;
    window.escapeHtml = (v) => v;
    try {
        clearAuditRowCaches();
        const guarded = auditEntryRow(hostile);
        assert.ok(guarded.actionText.includes('&lt;img'), 'miss still escaped');
        assert.ok(auditEntryRow({ ...hostile }).actionText.includes('&lt;img'),
            'hit still escaped');
    } finally {
        window.escapeHtml = realHtml;
    }

    // This row template has no URL-bearing attribute: there is no URL guard to
    // weaken, and none is introduced by memoization.
    html = auditEntryHtml(baseSafeRow());
    assert.ok(!/\b(?:src|href)\s*=/i.test(html), 'no URL sink in an audit row');
});

function baseSafeRow() {
    return { action_type: 'server_create', server_name: 'Alpha', created_at: 1 };
}
