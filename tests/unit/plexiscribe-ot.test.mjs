import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyOp,
    applyOps,
    cloneDoc,
    diffBlocks,
    diffTextComponents,
    applyTextComponents,
    transform,
    transformTextOps,
    createOtClient,
    normalizeBlocks,
    blockIndex,
    makeTextOp,
} from '../../src/js/plexiscribe/ot.js';

function docWithBlocks(blocks) {
    return { blocks: normalizeBlocks(blocks) };
}

function block(id, type, content, styles) {
    return { id, type: type || 'paragraph', content: content == null ? '' : String(content), styles: styles || {} };
}

// Build full-coverage text ops (an op must span the whole base string).
// Zero-length components are omitted since they are not valid ot.js ops.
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

function roundTrip(a, b) {
    // Verify the OT convergence property: applying a then b' equals applying
    // b then a' to a common base.
    const base = docWithBlocks([
        block('b1', 'paragraph', 'hello world'),
        block('b2', 'paragraph', 'foo bar'),
    ]);
    const [aPrimes, bPrimes] = transform(a, b, base);

    const left = cloneDoc(base);
    applyOp(left, a);
    applyOps(left, bPrimes);

    const right = cloneDoc(base);
    applyOp(right, b);
    applyOps(right, aPrimes);

    assert.deepEqual(left.blocks, right.blocks, `divergence for a=${JSON.stringify(a)} b=${JSON.stringify(b)}`);
}

// === text op helpers ===

test('applyTextComponents retains, inserts, and deletes correctly', () => {
    assert.equal(applyTextComponents('hello', [2, 'XY', 3]), 'heXYllo');
    assert.equal(applyTextComponents('hello', [1, -2, 2]), 'hlo');
    assert.equal(applyTextComponents('hello', [0, -5]), '');
    assert.equal(applyTextComponents('', [0, 'ab']), 'ab');
});

test('diffTextComponents produces a replace of the changed middle', () => {
    assert.deepEqual(diffTextComponents('hello', 'heXXo'), [2, -2, 'XX', 1]);
    assert.deepEqual(diffTextComponents('same', 'same'), []);
    assert.deepEqual(diffTextComponents('', 'abc'), ['abc']);
    assert.deepEqual(diffTextComponents('abc', ''), [-3]);
    assert.deepEqual(diffTextComponents('ab', 'abcd'), [2, 'cd']);
});

// === applyOp ===

test('applyOp applies text, block, type, style, and replace_all ops', () => {
    const doc = docWithBlocks([
        block('a', 'paragraph', 'hello'),
        block('b', 'paragraph', 'world'),
    ]);
    applyOp(doc, ins('a', 5, '!', 5));
    assert.equal(doc.blocks[0].content, 'hello!');

    applyOp(doc, del('a', 5, '!', 6));
    assert.equal(doc.blocks[0].content, 'hello');

    applyOp(doc, { op_type: 'ins_block', index: 1, block: block('c', 'heading1', 'C') });
    assert.deepEqual(doc.blocks.map((b) => b.id), ['a', 'c', 'b']);

    applyOp(doc, { op_type: 'del_block', block_id: 'a' });
    assert.deepEqual(doc.blocks.map((b) => b.id), ['c', 'b']);

    applyOp(doc, { op_type: 'set_type', block_id: 'b', type: 'blockquote' });
    assert.equal(doc.blocks.find((b) => b.id === 'b').type, 'blockquote');

    applyOp(doc, { op_type: 'set_style', block_id: 'b', styles: { color: 'red' } });
    assert.equal(doc.blocks.find((b) => b.id === 'b').styles.color, 'red');

    applyOp(doc, { op_type: 'replace_all', blocks: [block('z', 'paragraph', 'Z')] });
    assert.deepEqual(doc.blocks.map((b) => b.id), ['z']);
});

test('applyOp ignores unknown block ids', () => {
    const doc = docWithBlocks([block('b1', 'paragraph', 'abc')]);
    applyOp(doc, ins('missing', 0, 'X', 3));
    assert.equal(doc.blocks[0].content, 'abc');
});

// === transform property tests (text ops) ===

test('transform is convergent for insert/insert', () => {
    roundTrip(ins('b1', 2, 'AA', 11), ins('b1', 2, 'BB', 11));
    roundTrip(ins('b1', 0, 'AA', 11), ins('b1', 5, 'BB', 11));
    roundTrip(ins('b1', 5, 'AA', 11), ins('b1', 0, 'BB', 11));
});

test('transform is convergent for insert/delete', () => {
    roundTrip(ins('b1', 2, 'AA', 11), del('b1', 6, 'wor', 11));
    roundTrip(ins('b1', 8, 'AA', 11), del('b1', 6, 'wor', 11));
    roundTrip(ins('b1', 7, 'AA', 11), del('b1', 6, 'wor', 11));
    roundTrip(del('b1', 6, 'wor', 11), ins('b1', 2, 'AA', 11));
});

test('transform is convergent for delete/delete', () => {
    roundTrip(del('b1', 1, 'ell', 11), del('b1', 3, 'lo ', 11));
    roundTrip(del('b1', 1, 'ello wor', 11), del('b1', 2, 'llo', 11));
    roundTrip(del('b1', 1, 'ell', 11), del('b1', 1, 'ell', 11));
    roundTrip(del('b1', 0, 'hello', 11), del('b1', 6, 'world', 11));
});

test('text ops on different blocks commute', () => {
    roundTrip(ins('b1', 0, 'X', 11), ins('b2', 0, 'Y', 7));
    roundTrip(del('b1', 0, 'he', 11), ins('b2', 1, 'Z', 7));
});

// === structural transforms ===

test('transform is convergent for block inserts', () => {
    roundTrip(
        { op_type: 'ins_block', index: 1, block: block('c', 'paragraph', 'C'), client_id: 'c1', clock: 1 },
        { op_type: 'ins_block', index: 1, block: block('d', 'paragraph', 'D'), client_id: 'c2', clock: 1 },
    );
    roundTrip(
        { op_type: 'ins_block', index: 0, block: block('c', 'paragraph', 'C') },
        { op_type: 'ins_block', index: 2, block: block('d', 'paragraph', 'D') },
    );
});

test('transform is convergent for block insert vs block delete', () => {
    roundTrip({ op_type: 'ins_block', index: 2, block: block('d', 'paragraph', 'D') }, { op_type: 'del_block', block_id: 'a' });
    roundTrip({ op_type: 'del_block', block_id: 'a' }, { op_type: 'ins_block', index: 2, block: block('d', 'paragraph', 'D') });
    roundTrip({ op_type: 'del_block', block_id: 'b' }, { op_type: 'del_block', block_id: 'b' });
});

test('text op on a block deleted concurrently becomes a no-op', () => {
    const base = docWithBlocks([block('a', 'paragraph', 'A')]);
    const [aPrimes, bPrimes] = transform(ins('a', 0, 'X', 1), { op_type: 'del_block', block_id: 'a' }, base);
    assert.equal(aPrimes.length, 0);
    assert.equal(bPrimes.length, 1);
    assert.equal(bPrimes[0].op_type, 'del_block');
});

// === diffBlocks ===

test('diffBlocks detects insertions, deletions, and in-place edits', () => {
    const oldBlocks = [block('a', 'paragraph', 'A'), block('b', 'paragraph', 'B'), block('c', 'paragraph', 'C')];
    const newBlocks = [block('a', 'paragraph', 'A!'), block('b', 'heading1', 'B'), block('d', 'paragraph', 'D')];
    const ops = diffBlocks(oldBlocks, newBlocks);

    const opTypes = ops.map((o) => o.op_type);
    assert.ok(opTypes.includes('del_block'), 'missing block c becomes a delete');
    assert.ok(opTypes.includes('ins_block'), 'new block d becomes an insert');
    assert.ok(opTypes.includes('text'), 'content change in block a becomes a text op');
    assert.ok(opTypes.includes('set_type'), 'type change in block b becomes set_type');

    const delOp = ops.find((o) => o.op_type === 'del_block');
    assert.equal(delOp.block_id, 'c');

    const insOp = ops.find((o) => o.op_type === 'ins_block');
    assert.equal(insOp.block.id, 'd');

    const textOp = ops.find((o) => o.op_type === 'text');
    assert.equal(textOp.block_id, 'a');
});

test('diffBlocks applied to the old doc reproduces the new doc', () => {
    const oldBlocks = [block('a', 'paragraph', 'A'), block('b', 'paragraph', 'BB'), block('c', 'paragraph', 'C')];
    const newBlocks = [block('a', 'paragraph', 'AX'), block('d', 'heading1', 'D'), block('c', 'paragraph', 'C')];
    const ops = diffBlocks(oldBlocks, newBlocks);
    const rebuilt = docWithBlocks(oldBlocks);
    applyOps(rebuilt, ops);
    assert.deepEqual(rebuilt.blocks, normalizeBlocks(newBlocks));
});

// === two-client convergence ===

function converge(clientAOps, clientBOps, baseBlocks) {
    const a = createOtClient('A', { blocks: baseBlocks });
    const b = createOtClient('B', { blocks: baseBlocks });

    const aOps = clientAOps.map((op) => a.localOp(op));
    const bOps = clientBOps.map((op) => b.localOp(op));

    bOps.forEach((op) => a.receiveRemote(op, 1));
    aOps.forEach((op) => b.receiveRemote(op, 1));

    assert.deepEqual(a.doc.blocks, b.doc.blocks, 'convergence failed');
}

test('two clients typing in different paragraphs converge without clobbering', () => {
    converge(
        [ins('b1', 0, 'Hello ', 0)],
        [ins('b2', 0, 'World ', 0)],
        [block('b1', 'paragraph', ''), block('b2', 'paragraph', '')],
    );
});

test('two clients editing the same paragraph converge', () => {
    converge(
        [ins('b1', 0, 'foo ', 3)],
        [ins('b1', 0, 'bar ', 3)],
        [block('b1', 'paragraph', 'baz')],
    );
});

test('concurrent deletes in the same paragraph converge', () => {
    converge(
        [del('b1', 0, 'foo', 6)],
        [del('b1', 3, 'bar', 6)],
        [block('b1', 'paragraph', 'foobar')],
    );
});

test('concurrent block inserts converge', () => {
    converge(
        [{ op_type: 'ins_block', index: 1, block: block('x', 'paragraph', 'X') }],
        [{ op_type: 'ins_block', index: 1, block: block('y', 'paragraph', 'Y') }],
        [block('a', 'paragraph', 'A'), block('b', 'paragraph', 'B')],
    );
});

test('a block insert concurrent with a block delete converges', () => {
    converge(
        [{ op_type: 'ins_block', index: 1, block: block('x', 'paragraph', 'X') }],
        [{ op_type: 'del_block', block_id: 'a' }],
        [block('a', 'paragraph', 'A'), block('b', 'paragraph', 'B')],
    );
});

test('an ack removes the pending op without re-applying', () => {
    const a = createOtClient('A', { blocks: [block('b1', 'paragraph', 'x')] });
    const op = a.localOp(ins('b1', 1, 'y', 1));
    assert.equal(a.pending.length, 1);
    a.receiveRemote(op, 7);
    assert.equal(a.pending.length, 0);
    assert.equal(a.appliedSeq, 7);
    assert.equal(a.doc.blocks[0].content, 'xy');
});

test('blockIndex locates a block by stable id', () => {
    const doc = docWithBlocks([block('a'), block('b')]);
    assert.equal(blockIndex(doc, 'b'), 1);
    assert.equal(blockIndex(doc, 'nope'), -1);
});

// === canonical ot.js transform cases (sanity) ===

test('transformTextOps matches the canonical ot.js insert-inside-delete case', () => {
    // A: retain 2, insert "X", retain 3  (insert X at index 2 into "hello")
    // B: delete all 5 chars.
    const A = [2, 'X', 3];
    const B = [-5];
    const [aPrime, bPrime] = transformTextOps(A, B);

    const base = 'hello';
    assert.equal(applyTextComponents(applyTextComponents(base, A), bPrime), applyTextComponents(applyTextComponents(base, B), aPrime));
});

// === randomized two-client convergence ===

// A small deterministic PRNG so failures are reproducible.
function makeRng(seed) {
    let state = seed >>> 0;
    return function next() {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

function randomTextOp(rng, clientId, clock, baseLen) {
    const kind = rng() < 0.5 ? 'ins' : 'del';
    const pos = Math.floor(rng() * (baseLen + 1));
    const text = kind === 'ins' ? 'z' : (rng() < 0.5 ? 'ab' : 'c');
    if (kind === 'ins') return ins('b1', pos, text, baseLen);
    const length = Math.min(text.length, baseLen - pos);
    if (length <= 0) return ins('b1', pos, 'q', baseLen);
    return del('b1', pos, text.slice(0, length), baseLen);
}

test('randomized concurrent text edits converge across many seeds', () => {
    const baseBlocks = [block('b1', 'paragraph', 'hello world')];
    for (let seed = 1; seed <= 200; seed++) {
        const rng = makeRng(seed);
        const a = createOtClient('A', { blocks: baseBlocks });
        const b = createOtClient('B', { blocks: baseBlocks });

        // Each client makes 1-3 edits with a running base length. Keeping the
        // base length honest per edit requires tracking each client's own doc.
        const aOps = [];
        const bOps = [];
        const aCount = 1 + Math.floor(rng() * 3);
        const bCount = 1 + Math.floor(rng() * 3);
        for (let i = 0; i < aCount; i++) {
            const len = a.doc.blocks[0].content.length;
            aOps.push(a.localOp(randomTextOp(rng, 'A', i, len)));
        }
        for (let i = 0; i < bCount; i++) {
            const len = b.doc.blocks[0].content.length;
            bOps.push(b.localOp(randomTextOp(rng, 'B', i, len)));
        }

        bOps.forEach((op) => a.receiveRemote(op, 1));
        aOps.forEach((op) => b.receiveRemote(op, 1));

        assert.deepEqual(
            a.doc.blocks,
            b.doc.blocks,
            `convergence failed at seed ${seed}`,
        );
    }
});
