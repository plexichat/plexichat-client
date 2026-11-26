import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    cellDisplayText,
    buildCellDiff,
    createAuditTrail,
    resolveCell,
    applyConflictDecisions,
    renderConflictResolver,
} = await import('../../src/js/suite/apps/plexisum/workspace-conflict.js');

const cell = (row, column, value, extra = {}) => ({ row, column, value_type: 'text', value, ...extra });

test('cellDisplayText renders formulas, computed errors and booleans', () => {
    assert.equal(cellDisplayText(null), '(empty)');
    assert.equal(cellDisplayText(cell(0, 0, '')), '(empty)');
    assert.equal(cellDisplayText(cell(0, 0, 1, { value_type: 'boolean' })), 'TRUE');
    assert.equal(cellDisplayText(cell(0, 0, null, { value_type: 'formula', formula: 'A1+1' })), '=A1+1');
    assert.equal(cellDisplayText(cell(0, 0, null, {
        value_type: 'formula', formula: 'A1/B1', computed: { error: '#DIV/0!' },
    })), '#DIV/0!');
});

test('buildCellDiff reports only differing cells with stable addresses', () => {
    const local = [cell(0, 0, 'mine'), cell(1, 0, 'same'), cell(2, 0, 'only local')];
    const server = [cell(0, 0, 'theirs'), cell(1, 0, 'same'), cell(3, 0, 'only server')];
    const conflicts = buildCellDiff(local, server);
    assert.deepEqual(conflicts.map((c) => c.address), ['A1', 'A3', 'A4']);
    assert.deepEqual([conflicts[0].localText, conflicts[0].serverText], ['mine', 'theirs']);
    assert.equal(conflicts[1].server, null, 'local-only cell is a conflict');
    assert.equal(conflicts[2].local, null, 'server-only cell is a conflict');
    // Identical cells produce no conflict.
    assert.equal(buildCellDiff([cell(0, 0, 'x')], [cell(0, 0, 'x')]).length, 0);
});

test('buildCellDiff accepts Maps keyed by packed numeric cell keys', () => {
    const local = new Map([[0 * 16384 + 1, { value_type: 'text', value: 'local' }]]);
    const server = new Map([[1, { value_type: 'text', value: 'server' }]]);
    const conflicts = buildCellDiff(local, server);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].address, 'B1');
});

test('createAuditTrail records, copies, undoes and serializes decisions', () => {
    const now = (() => { let t = 1000; return () => (t += 1); })();
    const audit = createAuditTrail({ actor: 'alice', now });
    const first = audit.record({ key: '0:0', action: 'local', detail: 'A1' });
    assert.deepEqual(first, { seq: 1, timestamp: 1001, actor: 'alice', key: '0:0', action: 'local', detail: 'A1', cell: null });
    audit.record({ key: '0:1', action: 'server', detail: 'B1' });
    assert.equal(audit.size, 2);
    const entries = audit.entries();
    entries[0].action = 'tampered';
    assert.equal(audit.entries()[0].action, 'local', 'entries are defensive copies');
    assert.equal(JSON.parse(audit.serialize()).length, 2);
    assert.equal(audit.undoLast().key, '0:1');
    assert.equal(audit.size, 1);
});

test('resolveCell honours local, server and both choices and records an audit entry', () => {
    const conflict = {
        key: '0:0', address: 'A1',
        local: cell(0, 0, 'mine'), server: cell(0, 0, 'theirs'),
        localText: 'mine', serverText: 'theirs',
    };
    const audit = createAuditTrail({ actor: 'bob', now: () => 7 });
    assert.equal(resolveCell(conflict, 'local', audit).value, 'mine');
    assert.equal(resolveCell(conflict, 'server', audit).value, 'theirs');
    assert.equal(resolveCell(conflict, 'both', audit).value, 'theirs\nmine');
    assert.equal(resolveCell(conflict, 'unknown', null).value, 'theirs', 'unknown choice fails closed to server');
    assert.deepEqual(audit.entries().map((e) => e.action), ['local', 'server', 'both']);
});

test('applyConflictDecisions produces resolved cells in row-major order', () => {
    const conflicts = [
        { key: '1:0', row: 1, column: 0, address: 'A2', local: cell(1, 0, 'l2'), server: cell(1, 0, 's2'), localText: 'l2', serverText: 's2' },
        { key: '0:0', row: 0, column: 0, address: 'A1', local: cell(0, 0, 'l1'), server: cell(0, 0, 's1'), localText: 'l1', serverText: 's1' },
    ];
    const audit = createAuditTrail();
    const result = applyConflictDecisions(conflicts, { '0:0': 'local' }, audit);
    assert.deepEqual(result.cells.map((c) => c.value), ['l1', 's2']);
    assert.equal(result.audit.length, 2);
});

function makeConflicts() {
    return [
        { key: '0:0', row: 0, column: 0, address: 'A1', local: cell(0, 0, 'mine'), server: cell(0, 0, 'theirs'), localText: 'mine', serverText: 'theirs' },
        { key: '0:1', row: 0, column: 1, address: 'B1', local: cell(0, 1, 'local2'), server: cell(0, 1, 'server2'), localText: 'local2', serverText: 'server2' },
    ];
}
function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('renderConflictResolver renders side-by-side values with safe default choices', () => {
    let resolved = null;
    const overlay = renderConflictResolver({ conflicts: makeConflicts(), onResolve: (d) => { resolved = d; } });
    assert.equal(overlay.getAttribute('role'), 'dialog');
    assert.equal(overlay.querySelectorAll('.psr-row').length, 2);
    const first = overlay.querySelector('.psr-row');
    assert.equal(first.querySelector('.psr-local').textContent, 'mine');
    assert.equal(first.querySelector('.psr-server').textContent, 'theirs');
    assert.equal(first.querySelector('.psr-choice.is-server').getAttribute('aria-pressed'), 'true');
    assert.equal(overlay.querySelectorAll('.psr-audit-item').length, 0, 'no audit entry for defaults');
    click(overlay.querySelector('.psr-apply'));
    assert.deepEqual(resolved.map((d) => d.choice), ['server', 'server']);
});

test('renderConflictResolver accepts per-cell and bulk choices with an audit trail', () => {
    const audit = createAuditTrail({ actor: 'carol', now: () => 42 });
    let resolved = null;
    let entries = null;
    const overlay = renderConflictResolver({
        conflicts: makeConflicts(), audit,
        onResolve: (d, a) => { resolved = d; entries = a; },
    });
    const rows = overlay.querySelectorAll('.psr-row');
    click(rows[0].querySelector('.psr-choice.is-local'));
    assert.equal(rows[0].classList.contains('is-local'), true);
    assert.equal(rows[0].querySelector('.psr-choice.is-local').getAttribute('aria-pressed'), 'true');
    assert.equal(rows[1].querySelector('.psr-choice.is-server').getAttribute('aria-pressed'), 'true', 'other cell unchanged');
    assert.equal(overlay.querySelectorAll('.psr-audit-item').length, 1);
    click(overlay.querySelector('.psr-all-local'));
    assert.equal(overlay.querySelectorAll('.psr-audit-item').length, 3, 'bulk action records one entry per cell');
    click(overlay.querySelector('.psr-apply'));
    assert.deepEqual(resolved.map((d) => d.choice), ['local', 'local']);
    assert.equal(entries.length, 3);
    assert.equal(entries[0].actor, 'carol');
    assert.equal(entries[0].detail, 'A1');
});

test('renderConflictResolver cancels without resolving', () => {
    let called = false;
    const overlay = renderConflictResolver({ conflicts: makeConflicts(), onResolve: () => { called = true; } });
    document.body.appendChild(overlay);
    click(overlay.querySelector('.psr-cancel'));
    assert.equal(called, false);
    assert.equal(document.querySelector('.plexisum-conflict-resolver'), null);
});
