/**
 * Group-last compact spacing is a stamped class, not a :has() lookup.
 *
 * `.message-compact:not(:has(+ .message-compact))` (features/messages.css)
 * forced a sibling :has() scan for every row in the hot message list on
 * every style recalculation. The renderers now stamp
 * `message-compact-group-last` (message-grouping.js): logically in
 * createMessageElement via isCompactGroupLast(), and by DOM adjacency after
 * full-list renders and incremental append/replace/remove.
 * Scalar/attribute and stub-element assertions only - no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const messagesCss = read('../../src/css/features/messages.css');
const groupingJs = read('../../src/js/modules/messages/message-grouping.js');
const rendererJs = read('../../src/js/modules/messages/message-renderer.js');
const uiJs = read('../../src/js/modules/messages/message-ui.js');
const messagesJs = read('../../src/js/messages.js');

const { isCompactGroupLast, stampCompactGroupLast, stampCompactGroupLastRow } =
    await import('../../src/js/modules/messages/message-grouping.js');

/** Declaration block for an exact selector prelude (comments stripped). */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

test('the group-last rule is class-keyed and keeps its spacing declarations', () => {
    const block = blockFor(messagesCss, '.message-compact-group-last');
    assert.match(block, /padding-bottom:\s*10px\s*;/);
    assert.match(block, /margin-bottom:\s*2px\s*;/);
    assert.doesNotMatch(messagesCss.replace(/\/\*[\s\S]*?\*\//g, ''), /:has\(/,
        'messages.css carries no :has() sibling scan anymore');
});

test('renderers stamp the class instead of relying on :has()', () => {
    for (const [label, src] of [['message-renderer.js', rendererJs], ['message-ui.js', uiJs]]) {
        assert.match(src, /isCompactGroupLast\(messages, globalIndex\)/,
            `${label} stamps the logical group-last row on creation`);
        assert.match(src, /stampCompactGroupLast\(list\)/,
            `${label} re-stamps by DOM adjacency after full-list renders`);
    }
    assert.match(messagesJs, /stampCompactGroupLastRow\(msgEl\)/,
        'incremental appends re-stamp the new row and its predecessor');
    assert.match(groupingJs, /export function isCompactGroupLast/, 'grouping module owns the rule');
});

const msg = (id, authorId, createdAt) => ({ id, author_id: authorId, created_at: createdAt });

test('isCompactGroupLast matches the old :not(:has(+ .message-compact)) semantics', () => {
    const t0 = 1767225600000; // numeric epoch ms, as shouldCompactMessage expects
    const group = [
        msg('1', 'a', t0),
        msg('2', 'a', t0 + 60000),
        msg('3', 'a', t0 + 120000),
        msg('4', 'b', t0 + 180000),
        msg('5', 'b', t0 + 240000),
    ];
    // Row 0 is a full row (never compact); rows 1-2 compact; row 4 compact
    // and last overall; row 3 is full (author change) though it ends a group.
    assert.deepEqual(
        group.map((_, i) => isCompactGroupLast(group, i)),
        [false, false, true, false, true],
    );
    // A system row ends the group: the compact row before it is group-last.
    const withSystem = [...group.slice(0, 3), { ...msg('6', '0', t0 + 180000), metadata: { system: true } }];
    assert.equal(isCompactGroupLast(withSystem, 2), true);
    assert.equal(isCompactGroupLast(withSystem, 1), false);
});

/** Minimal element stub: classList + sibling links are all the stampers read. */
function stubRow(compact) {
    const classes = new Set(compact ? ['message-compact'] : ['message']);
    return {
        _classes: classes,
        nextElementSibling: null,
        previousElementSibling: null,
        classList: {
            contains: (c) => classes.has(c),
            toggle: (c, force) => { if (force) classes.add(c); else classes.delete(c); },
            add: (c) => classes.add(c),
        },
    };
}

function link(rows) {
    rows.forEach((row, i) => {
        row.previousElementSibling = rows[i - 1] || null;
        row.nextElementSibling = rows[i + 1] || null;
    });
    return rows;
}

test('stampCompactGroupLast marks only the last compact row of each run', () => {
    const rows = link([stubRow(false), stubRow(true), stubRow(true), stubRow(false), stubRow(true)]);
    stampCompactGroupLast({ children: rows });
    assert.deepEqual(
        rows.map((r) => r._classes.has('message-compact-group-last')),
        [false, false, true, false, true],
    );
    // A divider between compact rows ends the run, mirroring DOM adjacency.
    const divider = stubRow(false);
    divider._classes = new Set(['last-read-divider']);
    const split = link([stubRow(true), divider, stubRow(true)]);
    stampCompactGroupLast({ children: split });
    assert.equal(split[0]._classes.has('message-compact-group-last'), true);
    assert.equal(split[2]._classes.has('message-compact-group-last'), true);
});

test('stampCompactGroupLastRow re-stamps the predecessor after append/remove', () => {
    const rows = link([stubRow(true), stubRow(true)]);
    stampCompactGroupLast({ children: rows });
    assert.equal(rows[0]._classes.has('message-compact-group-last'), false);
    const appended = stubRow(true);
    appended.previousElementSibling = rows[1];
    rows[1].nextElementSibling = appended;
    stampCompactGroupLastRow(appended);
    assert.equal(rows[1]._classes.has('message-compact-group-last'), false,
        'the previous last row loses the mark once a compact row follows it');
    assert.equal(appended._classes.has('message-compact-group-last'), true);
    // Removal of the appended row: predecessor becomes group-last again.
    rows[1].nextElementSibling = null;
    stampCompactGroupLastRow(rows[1]);
    assert.equal(rows[1]._classes.has('message-compact-group-last'), true);
});
