import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyOp,
    applyMarks,
    applyOps,
    cloneDoc,
    diffBlocks,
    diffMarksForBlock,
    normalizeBlocks,
    transform,
    shiftMarksThroughText,
    transformBoundary,
    visibleMarks,
    createOtClient,
    makeTextOp,
} from '../../src/js/plexiscribe/ot.js';

function block(id, type, content, styles, marks) {
    return {
        id,
        type: type || 'paragraph',
        content: content == null ? '' : String(content),
        styles: styles || {},
        marks: marks || [],
    };
}

function docWithBlocks(blocks) {
    return { blocks: normalizeBlocks(blocks) };
}

function setMarks(blockId, start, end, key, value, clock, clientId) {
    const op = { op_type: 'set_marks', block_id: blockId, start, end, key, value };
    if (clock != null) op.clock = clock;
    if (clientId != null) op.client_id = clientId;
    return op;
}

function ins(blockId, pos, text, baseLen) {
    const ops = [];
    if (pos > 0) ops.push(pos);
    ops.push(text);
    if (baseLen - pos > 0) ops.push(baseLen - pos);
    return makeTextOp(blockId, ops);
}

function del(blockId, pos, text, baseLen) {
    const ops = [];
    if (pos > 0) ops.push(pos);
    ops.push(-String(text).length);
    const tail = baseLen - pos - String(text).length;
    if (tail > 0) ops.push(tail);
    return makeTextOp(blockId, ops);
}

// === applyMarks ===

test('applyMarks sets a mark over a range', () => {
    const marks = applyMarks([], 2, 7, 'bold', true, { clock: 1, client_id: 'A' });
    assert.deepEqual(visibleMarks(marks), [
        { start: 2, end: 7, key: 'bold', value: true },
    ]);
});

test('applyMarks extends and splits existing ranges', () => {
    // Bold [2,7), then bold [5,9): result bold [2,9) with the newer clock on
    // the overlap (which is invisible, so visible form is one merged range).
    const marks = applyMarks(
        applyMarks([], 2, 7, 'bold', true, { clock: 1, client_id: 'A' }),
        5,
        9,
        'bold',
        true,
        { clock: 2, client_id: 'A' },
    );
    assert.deepEqual(visibleMarks(marks), [{ start: 2, end: 9, key: 'bold', value: true }]);
});

test('applyMarks clears a mark over a sub-range', () => {
    const bold = applyMarks([], 0, 10, 'bold', true, { clock: 1, client_id: 'A' });
    const cleared = applyMarks(bold, 3, 7, 'bold', null, { clock: 2, client_id: 'A' });
    assert.deepEqual(visibleMarks(cleared), [
        { start: 0, end: 3, key: 'bold', value: true },
        { start: 7, end: 10, key: 'bold', value: true },
    ]);
});

test('applyMarks resolves same-key overlap by highest clock regardless of order', () => {
    const red = (m) => applyMarks(m, 0, 10, 'color', 'red', { clock: 1, client_id: 'A' });
    const blue = (m) => applyMarks(m, 5, 15, 'color', 'blue', { clock: 2, client_id: 'B' });

    const left = blue(red([]));
    const right = red(blue([]));
    assert.deepEqual(visibleMarks(left), visibleMarks(right));
    // red [0,5), blue [5,15) because blue has the higher clock on the overlap.
    assert.deepEqual(visibleMarks(left), [
        { start: 0, end: 5, key: 'color', value: 'red' },
        { start: 5, end: 15, key: 'color', value: 'blue' },
    ]);
});

test('a concurrent clear does not resurrect a lower-clock set (order independent)', () => {
    const set = (m) => applyMarks(m, 0, 5, 'bold', true, { clock: 1, client_id: 'A' });
    const clear = (m) => applyMarks(m, 0, 5, 'bold', null, { clock: 1, client_id: 'B' });

    // Different clients, same clock -> client_id tiebreak decides; both orders
    // must agree.
    const left = clear(set([]));
    const right = set(clear([]));
    assert.deepEqual(visibleMarks(left), visibleMarks(right));
});

test('different mark keys overlap without conflict', () => {
    const marks = applyMarks([], 0, 6, 'bold', true, { clock: 1, client_id: 'A' });
    const both = applyMarks(marks, 3, 9, 'italic', true, { clock: 2, client_id: 'A' });
    assert.deepEqual(visibleMarks(both), [
        { start: 0, end: 6, key: 'bold', value: true },
        { start: 3, end: 9, key: 'italic', value: true },
    ]);
});

// === transformBoundary / shiftMarksThroughText ===

test('transformBoundary maps start and end through insert/delete', () => {
    // insert "X" at 2 into "hello" (components [2, 'X', 3])
    const components = [2, 'X', 3];
    assert.equal(transformBoundary(2, components, true), 3); // start pushed right
    assert.equal(transformBoundary(5, components, false), 6); // end pushed right
    assert.equal(transformBoundary(1, components, true), 1); // before insert: unchanged
    assert.equal(transformBoundary(0, components, false), 0);
});

test('shiftMarksThroughText moves ranges past an insertion', () => {
    const marks = [{ start: 2, end: 7, key: 'bold', value: true }];
    const shifted = shiftMarksThroughText(marks, [2, 'XX', 9]);
    assert.deepEqual(visibleMarks(shifted), [{ start: 4, end: 9, key: 'bold', value: true }]);
});

test('shiftMarksThroughText drops a range fully covered by a deletion', () => {
    const marks = [{ start: 2, end: 5, key: 'italic', value: true }];
    // delete chars 1..5 (component [-4] after retaining 1)
    const shifted = shiftMarksThroughText(marks, [1, -4, 6]);
    assert.deepEqual(visibleMarks(shifted), []);
});

// === transform(set_marks, text) convergence ===

function roundTripMarks(a, b, baseBlocks) {
    const base = docWithBlocks(baseBlocks);
    const [aPrimes, bPrimes] = transform(a, b, base);

    const left = cloneDoc(base);
    applyOp(left, a);
    applyOps(left, bPrimes);

    const right = cloneDoc(base);
    applyOp(right, b);
    applyOps(right, aPrimes);

    assert.deepEqual(
        left.blocks,
        right.blocks,
        `divergence for a=${JSON.stringify(a)} b=${JSON.stringify(b)}`,
    );
}

test('set_marks vs concurrent text insert converges', () => {
    roundTripMarks(
        setMarks('b1', 2, 7, 'bold', true, 1, 'A'),
        ins('b1', 2, 'X', 11),
        [block('b1', 'paragraph', 'hello world')],
    );
});

test('set_marks vs concurrent text delete converges', () => {
    roundTripMarks(
        setMarks('b1', 2, 7, 'bold', true, 1, 'A'),
        del('b1', 1, 'ell', 11),
        [block('b1', 'paragraph', 'hello world')],
    );
});

test('set_marks on a block deleted concurrently becomes a no-op', () => {
    const base = docWithBlocks([block('a', 'paragraph', 'A')]);
    const [aPrimes, bPrimes] = transform(
        setMarks('a', 0, 1, 'bold', true, 1, 'A'),
        { op_type: 'del_block', block_id: 'a' },
        base,
    );
    assert.equal(aPrimes.length, 0);
    assert.equal(bPrimes.length, 1);
    assert.equal(bPrimes[0].op_type, 'del_block');
});

test('concurrent same-key set_marks with different values converge via clock', () => {
    const baseBlocks = [block('b1', 'paragraph', 'hello world')];
    const base = docWithBlocks(baseBlocks);
    // A bolds [2,7), B clears [4,9) with a higher clock -> B wins the overlap.
    const a = setMarks('b1', 2, 7, 'bold', true, 1, 'A');
    const b = setMarks('b1', 4, 9, 'bold', null, 2, 'B');
    const [aPrimes, bPrimes] = transform(a, b, base);

    const left = cloneDoc(base);
    applyOp(left, a);
    applyOps(left, bPrimes);

    const right = cloneDoc(base);
    applyOp(right, b);
    applyOps(right, aPrimes);

    assert.deepEqual(left.blocks, right.blocks);
    // Only [2,4) remains bold.
    assert.deepEqual(visibleMarks(left.blocks[0].marks), [
        { start: 2, end: 4, key: 'bold', value: true },
    ]);
});

// === diffMarksForBlock / diffBlocks ===

test('diffMarksForBlock emits a set_marks op for a formatting change', () => {
    const oldBlock = block('b1', 'paragraph', 'hello', {}, []);
    const newBlock = block('b1', 'paragraph', 'hello', {}, [
        { start: 1, end: 4, key: 'bold', value: true },
    ]);
    const ops = diffMarksForBlock(oldBlock, newBlock, []);
    assert.deepEqual(ops, [
        { op_type: 'set_marks', block_id: 'b1', start: 1, end: 4, key: 'bold', value: true },
    ]);
});

test('diffMarksForBlock emits a clear for removed formatting', () => {
    const oldBlock = block('b1', 'paragraph', 'hello', {}, [
        { start: 0, end: 5, key: 'underline', value: true },
    ]);
    const newBlock = block('b1', 'paragraph', 'hello', {}, []);
    const ops = diffMarksForBlock(oldBlock, newBlock, []);
    assert.deepEqual(ops, [
        { op_type: 'set_marks', block_id: 'b1', start: 0, end: 5, key: 'underline', value: null },
    ]);
});

test('diffMarksForBlock emits a set_marks when the DOM extends a mark over typed text', () => {
    // Typing "X" at the end of a bold "hello" extends the bold range in the
    // DOM to cover the new char. The text op does not carry mark info (the
    // inserted char is unmarked in the model), so diffMarksForBlock re-emits a
    // set_marks to extend the bold over the freshly typed char.
    const oldBlock = block('b1', 'paragraph', 'hello', {}, [
        { start: 0, end: 5, key: 'bold', value: true },
    ]);
    const newBlock = block('b1', 'paragraph', 'helloX', {}, [
        { start: 0, end: 6, key: 'bold', value: true },
    ]);
    const components = [5, 'X'];
    const ops = diffMarksForBlock(oldBlock, newBlock, components);
    assert.deepEqual(ops, [
        { op_type: 'set_marks', block_id: 'b1', start: 5, end: 6, key: 'bold', value: true },
    ]);
});

test('diffBlocks reproduces the new document including marks', () => {
    const oldBlocks = [
        block('a', 'paragraph', 'hello', {}, [{ start: 0, end: 5, key: 'bold', value: true }]),
        block('b', 'paragraph', 'world'),
    ];
    const newBlocks = [
        block('a', 'paragraph', 'hello!', {}, [{ start: 0, end: 6, key: 'bold', value: true }]),
        block('b', 'paragraph', 'world', {}, [{ start: 1, end: 3, key: 'italic', value: true }]),
    ];
    const ops = diffBlocks(oldBlocks, newBlocks);
    const rebuilt = docWithBlocks(oldBlocks);
    applyOps(rebuilt, ops);
    assert.deepEqual(rebuilt.blocks, normalizeBlocks(newBlocks));
});

// === two-client convergence with marks ===

function converge(clientAOps, clientBOps, baseBlocks) {
    const a = createOtClient('A', { blocks: baseBlocks });
    const b = createOtClient('B', { blocks: baseBlocks });

    const aOps = clientAOps.map((op) => a.localOp(op));
    const bOps = clientBOps.map((op) => b.localOp(op));

    bOps.forEach((op) => a.receiveRemote(op, 1));
    aOps.forEach((op) => b.receiveRemote(op, 1));

    assert.deepEqual(a.doc.blocks, b.doc.blocks, 'convergence failed');
}

test('one client bolds while the other types: both converge with the bold preserved', () => {
    converge(
        [setMarks('b1', 0, 5, 'bold', true)],
        [ins('b1', 5, ' world', 5)],
        [block('b1', 'paragraph', 'hello')],
    );
});

test('concurrent formatting on different blocks converges', () => {
    converge(
        [setMarks('b1', 0, 3, 'bold', true)],
        [setMarks('b2', 0, 3, 'italic', true)],
        [block('b1', 'paragraph', 'abc'), block('b2', 'paragraph', 'def')],
    );
});

test('concurrent same-key formatting on overlapping ranges converges', () => {
    converge(
        [setMarks('b1', 0, 5, 'color', 'red')],
        [setMarks('b1', 3, 8, 'color', 'blue')],
        [block('b1', 'paragraph', 'hello world')],
    );
});

// === randomized convergence including marks ===

function makeRng(seed) {
    let state = seed >>> 0;
    return function next() {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

test('randomized concurrent text + mark edits converge across many seeds', () => {
    const keys = ['bold', 'italic', 'underline', 'color'];
    for (let seed = 1; seed <= 300; seed++) {
        const rng = makeRng(seed);
        const baseBlocks = [block('b1', 'paragraph', 'hello world')];
        const a = createOtClient('A', { blocks: baseBlocks });
        const b = createOtClient('B', { blocks: baseBlocks });

        const aOps = [];
        const bOps = [];
        const aCount = 1 + Math.floor(rng() * 3);
        const bCount = 1 + Math.floor(rng() * 3);
        for (let i = 0; i < aCount; i++) {
            const op = randomEdit(rng, 'A', i, a.doc.blocks[0].content.length);
            aOps.push(a.localOp(op));
        }
        for (let i = 0; i < bCount; i++) {
            const op = randomEdit(rng, 'B', i, b.doc.blocks[0].content.length);
            bOps.push(b.localOp(op));
        }

        bOps.forEach((op) => a.receiveRemote(op, 1));
        aOps.forEach((op) => b.receiveRemote(op, 1));

        assert.deepEqual(a.doc.blocks, b.doc.blocks, `convergence failed at seed ${seed}`);
    }

    function randomEdit(rng, clientId, clock, baseLen) {
        const kind = rng();
        if (kind < 0.45) {
            const pos = Math.floor(rng() * (baseLen + 1));
            return ins('b1', pos, 'z', baseLen);
        }
        if (kind < 0.6 && baseLen > 0) {
            const pos = Math.floor(rng() * baseLen);
            const length = Math.min(1 + Math.floor(rng() * 2), baseLen - pos);
            return del('b1', pos, 'x'.repeat(length), baseLen);
        }
        // Otherwise a mark edit.
        const key = keys[Math.floor(rng() * keys.length)];
        const start = Math.floor(rng() * (baseLen + 1));
        const end = Math.min(baseLen, start + 1 + Math.floor(rng() * 4));
        if (end <= start) return setMarks('b1', start, Math.min(baseLen, start + 1), key, true);
        const value = key === 'color' ? ['red', 'blue', null][Math.floor(rng() * 3)] : rng() < 0.5 ? true : null;
        return setMarks('b1', start, end, key, value);
    }
});
