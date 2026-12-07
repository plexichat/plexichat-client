/**
 * Remote PlexiScribe inline-mark maps must not be reparented by `__proto__`.
 *
 * A peer's `ins_block` op carries `op.block.marks` as raw JSON. `JSON.parse`
 * keeps `__proto__` as an ordinary *own* key, so the old
 * `Object.assign({}, m)` inside `cloneMarks()` invoked the inherited
 * `__proto__` setter and reparented each cloned mark. `normalizeMark()` then
 * read `mark.key` / `mark.value` by *inherited* lookup and adopted
 * attacker-chosen formatting (e.g. `key:"link"`, an arbitrary `value`) into
 * document state that never appeared as an own key on the wire object.
 *
 * `cloneMarks()` now routes every mark through `safeCloneObject()` (drops the
 * three dangerous keys, defines the rest as own data properties), so a remote
 * peer can no longer reparent the clone or smuggle formatting values through
 * an inherited prototype.
 *
 * Every detector is first exercised against a raw `Object.assign` copy so the
 * assertions cannot pass vacuously. Assertions are boolean (no deep object
 * diffs, which OOM on large happy-dom trees).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const {
    cloneMarks,
    cloneOp,
    createOtClient,
    normalizeBlock,
} = await import('../../src/js/plexiscribe/ot/index.js');
const { createEditor } = await import('../../src/js/plexiscribe/editor.js');

const UNSAFE = ['__proto__', 'constructor', 'prototype'];

/** A mark whose prototype carries the formatting instead of an own key. */
function evilMarks(value = 'javascript:alert(1)') {
    return JSON.parse(
        '[{"__proto__":{"key":"link","value":"' + value + '","start":0,"end":3},"start":0,"end":3}]',
    );
}

function insBlockOp(marks) {
    return {
        op_type: 'ins_block',
        block: { id: 'b1', type: 'paragraph', content: 'hi', styles: {}, marks },
        index: 0,
    };
}

test('fixture guard: raw Object.assign really is reparented by the payload', () => {
    const raw = Object.assign({}, evilMarks()[0]);
    assert.equal(Object.getPrototypeOf(raw) === Object.prototype, false,
        'fixture no longer demonstrates reparenting');
    assert.equal(raw.key === 'link', true, 'inherited key must be visible pre-fix');
    assert.equal(raw.value === 'javascript:alert(1)', true, 'inherited value visible pre-fix');
    assert.equal(({}).polluted, undefined, 'fixture must not touch Object.prototype');
});

test('cloneMarks keeps marks prototype-clean and drops inherited formatting', () => {
    const cloned = cloneMarks(evilMarks());
    assert.equal(cloned.length === 1, true);
    assert.equal(Object.getPrototypeOf(cloned[0]) === Object.prototype, true,
        'clone must keep the plain Object.prototype');
    for (const key of UNSAFE) {
        assert.equal(Object.hasOwn(cloned[0], key), false, `own ${key} key leaked through`);
    }
    assert.equal(cloned[0].key === undefined, true, 'inherited key must not survive');
    assert.equal(cloned[0].value === undefined, true, 'inherited value must not survive');

    // Non-vacuity: a legitimate own-keyed mark still clones intact.
    const legit = cloneMarks([{ start: 0, end: 2, key: 'bold', value: true }]);
    assert.equal(legit[0].key === 'bold', true);
    assert.equal(legit[0].value === true, true);
    assert.equal(Object.getPrototypeOf(legit[0]) === Object.prototype, true);
});

test('normalizeBlock cannot adopt a mark key through an inherited prototype', () => {
    const block = normalizeBlock({ id: 'b1', marks: evilMarks() });
    assert.equal(block.marks.length === 0, true, 'degenerate mark should be dropped');
    assert.equal(({}).polluted, undefined, 'Object.prototype untouched');
});

test('cloneOp cannot reparent a remote ins_block op or its marks', () => {
    const op = JSON.parse(
        '{"__proto__":{"evil":true},"op_type":"ins_block","block":{"id":"b1",' +
        '"marks":[{"__proto__":{"key":"link","value":"EVIL","start":0,"end":3},"start":0,"end":3}]}}',
    );
    const cloned = cloneOp(op);
    assert.equal(Object.getPrototypeOf(cloned) === Object.prototype, true);
    assert.equal(cloned.evil === undefined, true);
    assert.equal(Object.getPrototypeOf(cloned.block.marks[0]) === Object.prototype, true);
    assert.equal(cloned.block.marks[0].key === undefined, true);
    assert.equal(cloned.block.marks[0].value === undefined, true);
});

test('receiveRemote(ins_block) cannot inject an inherited mark into document state', () => {
    const client = createOtClient('local');
    client.receiveRemote(insBlockOp(evilMarks()), 1);
    const marks = client.doc.blocks[0].marks;
    assert.equal(marks.length === 0, true, 'no attacker-influenced mark should exist');
    assert.equal(({}).polluted, undefined, 'Object.prototype untouched');
    assert.equal(client.appliedSeq === 1, true, 'op still applied normally');
});

test('happy DOM: legit remote marks still render; injected link is never live markup', () => {
    // A legitimate own-keyed remote mark must still reach the rendered DOM.
    const client = createOtClient('local');
    client.receiveRemote(
        insBlockOp([
            { start: 0, end: 2, key: 'bold', value: true },
            { start: 0, end: 2, key: 'link', value: 'javascript:alert(1)' },
        ]),
        1,
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    createEditor(container, { blocks: client.doc.blocks });
    const html = container.innerHTML;
    assert.equal(html.includes('<b>'), true, 'legit bold mark must still render');
    assert.equal(html.toLowerCase().includes('javascript:'), false,
        'no scriptable href from a mark value');
    const anchors = container.querySelectorAll('a');
    assert.equal(anchors.length === 1, true);
    assert.equal(anchors[0].getAttribute('href') === '#', true,
        'scriptable link value is neutralised at the DOM sink');
});
