// Perf + security regression for the server moderation tab:
//   1. The ban list mounted one DOM node + one listener per ban, rebuilt on
//      every load/unban. A server-controlled list of arbitrary length is now
//      windowed with BoundedList (same helper as audit logs / bots).
//   2. formatAuditAction rebuilt a 20-entry lookup object for every audit row.
//      The table is now a module constant and unknown labels use a bounded memo.
// Both changes keep the exact same escaped markup and sanitizer calls; this
// file asserts the before/after work counts, the XSS guards, and that a server
// switch cannot leave a stale handler pointing at the previous server's data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
// Clobber the mutable bridges with identity functions: production uses the
// static imports, so a windowed row must still escape every hostile value.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;
globalThis.escapeHtml = identity;
globalThis.escapeAttribute = identity;
globalThis.sanitizeUrl = identity;
globalThis.showElementLoading = () => {};
globalThis.formatTimestamp = () => '12:00';
window.showToast = () => {};
globalThis.confirm = () => true;

await import('../../src/js/ui/bounded-list.js');
const mod = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);
const {
    loadServerBans,
    banRowHtml,
    banRowStats,
    resetBanRowStats,
    formatAuditAction,
    auditLabelStats,
    resetAuditLabelStats,
    auditLabelCacheSize,
} = mod;
const BoundedList = window.BoundedList;
assert.ok(BoundedList, 'BoundedList installed by the module import');

const XSS_ID = '"><img src=x onerror="window.__pwned=1">';
const XSS_TEXT = '<img src=x onerror="window.__pwned=1">';

function makeBans(count, hostileFirst = false) {
    const bans = [];
    for (let i = 0; i < count; i += 1) {
        bans.push({
            user_id: hostileFirst && i === 0 ? XSS_ID : `user-${i}`,
            user: { username: hostileFirst && i === 0 ? XSS_TEXT : `User ${i}` },
            reason: hostileFirst && i === 0 ? XSS_TEXT : `Reason ${i}`,
        });
    }
    return bans;
}

function setupList() {
    // The bans list is shared across servers, so loadServerBans only paints a
    // response for the still-active server/account. Mirror the app context.
    globalThis.AppState = window.AppState = {
        currentUser: { id: 'user-a' },
        currentServer: { id: 'srv' },
    };
    document.body.innerHTML = '<div id="bans-list"></div>';
    const list = document.getElementById('bans-list');
    Object.defineProperty(list, 'clientHeight', { value: 600, configurable: true });
    return list;
}

function normalized(node) {
    const clone = node.cloneNode(true);
    clone.removeAttribute('data-bounded-key');
    clone.removeAttribute('data-bounded-index');
    return clone.outerHTML;
}

function expectedRow(ban) {
    const template = document.createElement('template');
    // The exact former full-render template, using the canonical (static)
    // escapers so the comparison is independent of the windowing machinery.
    template.innerHTML = `
        <div class="ban-item" data-user-id="${sanitize.escapeAttribute(String(ban.user_id))}">
            <div class="ban-info">
                <span class="ban-username">${sanitize.escapeHtml(ban.user?.username || 'Unknown User')}</span>
                <span class="ban-reason">${ban.reason ? sanitize.escapeHtml(ban.reason) : 'No reason provided'}</span>
            </div>
            <button class="btn btn-small btn-secondary unban-btn" title="Unban this user">Unban</button>
        </div>
    `;
    return template.content.firstElementChild;
}

function installApi(bansByServer, unbanCalls) {
    globalThis.PlexiAPI = {
        async getBans(serverId) { return bansByServer[serverId] || []; },
        async unbanMember(serverId, userId) {
            unbanCalls.push([String(serverId), String(userId)]);
            return {};
        },
    };
}

test('windowed bans: bounded DOM work vs the old full-row render (before/after)', async () => {
    const bans = makeBans(900);
    installApi({ srv: bans }, []);
    const list = setupList();

    // "Before": the old path built the row template once per ban.
    resetBanRowStats();
    const before = bans.map((ban) => banRowHtml(ban)).join('');
    const beforeBuilds = banRowStats.computations;
    assert.equal(beforeBuilds, 900);
    assert.ok(before.includes('user-899'));

    // "After": rendering the same 900 bans through the windowed path builds
    // only the mounted slice, not the whole response.
    resetBanRowStats();
    await loadServerBans('srv');
    const afterBuilds = banRowStats.computations;
    const rows = [...list.querySelectorAll('.ban-item')];

    assert.ok(afterBuilds < beforeBuilds / 5,
        `row work dropped from ${beforeBuilds} to ${afterBuilds}`);
    assert.ok(afterBuilds <= BoundedList.MAX_MOUNTED_ROWS + 1);
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows capped, got ${rows.length}`);
    assert.ok(list.querySelector('.bounded-list-spacer-top'));
    assert.ok(list.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(parseFloat(list.querySelector('.bounded-list-spacer-bottom').style.height) > 0, true,
        'off-screen rows still account for scroll height');

    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(bans[index])),
            `row ${index} is byte-identical to the former full render`);
    });
    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key mounted twice');
});

test('windowed bans keep every XSS guard with clobbered window bridges', async () => {
    const bans = makeBans(600, true);
    installApi({ srv: bans }, []);
    const list = setupList();
    globalThis.window.__pwned = undefined;
    await loadServerBans('srv');

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.ok(list.textContent.includes(XSS_TEXT), 'payload survives only as text');
    assert.ok(list.innerHTML.includes('&quot;'), 'hostile id is attribute-escaped');
    assert.equal(list.querySelector('.ban-item').dataset.userId, XSS_ID,
        'escaped attribute round-trips to the original id');
});

test('scroll swaps a keyed window and restores scroll position', async () => {
    const bans = makeBans(900);
    installApi({ srv: bans }, []);
    const list = setupList();
    await loadServerBans('srv');

    const firstNode = list.querySelector('.ban-item');
    const firstId = firstNode.dataset.userId;
    list.scrollTop = 20;
    list.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();
    assert.ok(list.querySelector('.ban-item') === firstNode, 'surviving key keeps its node');

    list.scrollTop = 12000;
    list.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();
    assert.equal(list.scrollTop, 12000);
    const ids = [...list.querySelectorAll('.ban-item')].map((el) => el.dataset.userId);
    assert.ok(ids.length > 0 && ids.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(ids[0], firstId, 'a different slice is mounted');
    assert.equal(new Set(ids).size, ids.length, 'no ban mounted twice');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 2);
});

test('unban uses the server of the current render; a server switch drops stale rows', async () => {
    const calls = [];
    const s1 = makeBans(3).map((b) => ({ ...b, user_id: 's1-user' }));
    const s2 = makeBans(3).map((b) => ({ ...b, user_id: 's2-user' }));
    installApi({ s1, s2 }, calls);
    const list = setupList();

    AppState.currentServer = { id: 's1' };
    await loadServerBans('s1');
    assert.equal(list.querySelector('.ban-item').dataset.userId, 's1-user');
    AppState.currentServer = { id: 's2' };
    await loadServerBans('s2');
    assert.equal(list.querySelector('.ban-item').dataset.userId, 's2-user',
        'no stale ban data survives the server switch');
    assert.equal(list.textContent.includes('s1-user'), false);

    list.querySelector('.unban-btn').click();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(calls, [['s2', 's2-user']],
        'the handler targets the active server, never the previous one');
});

test('small ban list keeps the full, identical render with no spacers', async () => {
    const bans = makeBans(3, true);
    installApi({ srv: bans }, []);
    const list = setupList();
    await loadServerBans('srv');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 0);
    const rows = [...list.querySelectorAll('.ban-item')];
    assert.equal(rows.length, 3);
    rows.forEach((row, index) => {
        assert.equal(normalized(row), normalized(expectedRow(bans[index])));
    });
});

test('formatAuditAction: constant table + bounded memo, hashes/counts showcase', () => {
    resetAuditLabelStats();
    assert.equal(formatAuditAction('MEMBER_BAN'), 'banned member');
    assert.equal(formatAuditAction('MEMBER_BAN'), 'banned member');
    // Known labels hit the frozen table: no derivation, no cache growth.
    assert.equal(auditLabelStats.computations, 0);
    assert.equal(auditLabelCacheSize(), 0);

    const hostile = 'SOME_UNKNOWN_ACTION';
    const label = formatAuditAction(hostile);
    assert.equal(label, 'some unknown action');
    for (let i = 0; i < 99; i += 1) assert.equal(formatAuditAction(hostile), label);
    assert.equal(auditLabelStats.computations, 1, 'unknown label derived once');
    assert.equal(auditLabelStats.hits, 99, 'repeats are memo hits');

    for (let i = 0; i < 1000; i += 1) formatAuditAction(`UPSTREAM_ACTION_${i}`);
    assert.ok(auditLabelCacheSize() <= 256, 'cache is bounded against hostile unique keys');
});
