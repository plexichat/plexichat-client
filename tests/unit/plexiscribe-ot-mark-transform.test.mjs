// Inline-mark transformation: the half of the OT layer that keeps formatting
// attached to the right characters while concurrent edits insert and delete
// text around it. A mark that shifts the wrong way silently re-formats the
// wrong words on the other client, so the boundaries are asserted exactly:
// shifts, splits around insertions, drops over deletions, Lamport-clock
// conflict resolution, and the set_marks splitting done by `transform`.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyMarks,
    applyOp,
    applyOps,
    clampIndex,
    cloneDoc,
    diffMarksForBlock,
    genId,
    makeBlock,
    normalizeBlocks,
    shiftMarkRange,
    shiftMarksThroughText,
    transform,
    transformBoundary,
    visibleMarks,
} from '../../src/js/plexiscribe/ot.js';

function docWithBlocks(blocks) {
    return { blocks: normalizeBlocks(blocks) };
}

function block(id, content, marks) {
    return { id, type: 'paragraph', content: content == null ? '' : String(content), styles: {}, marks };
}

// === transformBoundary ===

test('transformBoundary pushes a mark start past an insert at its position but keeps a mark end before it', () => {
    // "hello" -> retain 2, insert "X", retain 3.
    const components = [2, 'X', 3];

    assert.equal(transformBoundary(0, components, true), 0, 'a start before the insert is untouched');
    assert.equal(transformBoundary(2, components, true), 3, 'a start at the insert moves right, so the inserted text stays unmarked');
    assert.equal(transformBoundary(2, components, false), 2, 'an end at the insert stays left, so the inserted text stays outside the mark');
    assert.equal(transformBoundary(3, components, false), 4, 'an end after the insert shifts by the inserted length');
    assert.equal(transformBoundary(5, components, false), 6, 'the end of the base maps to the end of the result');
});

test('transformBoundary collapses a boundary inside a deleted span to the deletion start', () => {
    // "hello" -> retain 2, delete 2, retain 1.
    const components = [2, -2, 1];

    assert.equal(transformBoundary(1, components, true), 1, 'a boundary before the delete is unchanged');
    assert.equal(transformBoundary(2, components, true), 2, 'the deletion start is the deletion start');
    assert.equal(transformBoundary(3, components, false), 2, 'a boundary inside the deleted span collapses');
    assert.equal(transformBoundary(4, components, true), 2, 'the deletion end also collapses to its start');
    assert.equal(transformBoundary(5, components, true), 3, 'a boundary after the delete shifts back by the deleted length');
});

test('transformBoundary tolerates missing components', () => {
    assert.equal(transformBoundary(0, null, true), 0);
    assert.equal(transformBoundary(0, [], false), 0);
});

// === shiftMarkRange ===

test('shiftMarkRange splits a mark around an insertion but keeps both halves', () => {
    // "hello world" -> retain 2, insert "X", retain 9.
    const components = [2, 'X', 9];
    assert.deepEqual(shiftMarkRange(0, 5, components), [[0, 2], [3, 6]]);
    assert.deepEqual(shiftMarkRange(2, 3, components), [[3, 4]], 'a mark starting at the insert moves with it');
    assert.deepEqual(shiftMarkRange(0, 2, components), [[0, 2]], 'an insertion at the mark end does not extend it');
});

test('shiftMarkRange drops deleted portions and shifts what follows', () => {
    // "hello world" -> retain 2, delete 2, retain 7.
    const components = [2, -2, 7];
    assert.deepEqual(shiftMarkRange(1, 4, components), [[1, 2]], 'the retained head survives, the deleted tail is dropped');
    assert.deepEqual(shiftMarkRange(2, 4, components), [], 'a mark entirely inside the deletion disappears');
    assert.deepEqual(shiftMarkRange(5, 7, components), [[3, 5]], 'a mark after the deletion shifts back');
    assert.deepEqual(shiftMarkRange(0, 11, components), [[0, 2], [2, 9]], 'a mark covering the whole block is split at the deletion');
});

test('shiftMarksThroughText preserves mark identity while splitting', () => {
    const marks = [{ start: 0, end: 5, key: 'bold', value: true, clock: 3, client_id: 'A' }];
    const shifted = shiftMarksThroughText(marks, [2, 'X', 9]);
    assert.deepEqual(shifted, [
        { start: 0, end: 2, key: 'bold', value: true, clock: 3, client_id: 'A' },
        { start: 3, end: 6, key: 'bold', value: true, clock: 3, client_id: 'A' },
    ]);
});

// === applyMarks ===

test('applyMarks keeps disjoint same-key ranges separate', () => {
    const marks = [{ start: 0, end: 2, key: 'bold', value: true, clock: 1, client_id: 'A' }];
    const result = applyMarks(marks, 4, 6, 'bold', true, { clock: 1, client_id: 'A' });
    assert.deepEqual(result, [
        { start: 0, end: 2, key: 'bold', value: true, clock: 1, client_id: 'A' },
        { start: 4, end: 6, key: 'bold', value: true, clock: 1, client_id: 'A' },
    ]);
});

test('applyMarks lets the higher Lamport clock win an overlap', () => {
    const marks = [{ start: 0, end: 4, key: 'bold', value: true, clock: 1, client_id: 'A' }];
    const result = applyMarks(marks, 1, 3, 'bold', false, { clock: 5, client_id: 'B' });
    assert.deepEqual(result, [
        { start: 0, end: 1, key: 'bold', value: true, clock: 1, client_id: 'A' },
        { start: 1, end: 3, key: 'bold', value: null, clock: 5, client_id: 'B' },
        { start: 3, end: 4, key: 'bold', value: true, clock: 1, client_id: 'A' },
    ]);
    assert.deepEqual(visibleMarks(result), [
        { start: 0, end: 1, key: 'bold', value: true },
        { start: 3, end: 4, key: 'bold', value: true },
    ], 'a clear tombstone is not visible formatting');
});

test('applyMarks ignores a stale lower-clock edit entirely', () => {
    const marks = [{ start: 0, end: 4, key: 'bold', value: true, clock: 5, client_id: 'A' }];
    const result = applyMarks(marks, 1, 3, 'bold', false, { clock: 2, client_id: 'B' });
    assert.deepEqual(result, [{ start: 0, end: 4, key: 'bold', value: true, clock: 5, client_id: 'A' }]);
});

test('applyMarks keeps a clear tombstone so a late lower-clock set cannot resurrect the mark', () => {
    const cleared = applyMarks([], 0, 3, 'bold', null, { clock: 2, client_id: 'B' });
    assert.deepEqual(cleared, [{ start: 0, end: 3, key: 'bold', value: null, clock: 2, client_id: 'B' }]);
    assert.deepEqual(visibleMarks(cleared), []);

    assert.deepEqual(
        applyMarks(cleared, 0, 3, 'bold', true, { clock: 1, client_id: 'A' }),
        [{ start: 0, end: 3, key: 'bold', value: null, clock: 2, client_id: 'B' }],
        'the stale set loses to the tombstone',
    );
    assert.deepEqual(
        applyMarks(cleared, 0, 3, 'bold', true, { clock: 3, client_id: 'C' }),
        [{ start: 0, end: 3, key: 'bold', value: true, clock: 3, client_id: 'C' }],
        'a newer set beats the tombstone',
    );
});

test('applyMarks leaves other keys untouched and fills only the uncovered gaps', () => {
    const marks = [{ start: 2, end: 6, key: 'bold', value: true, clock: 5, client_id: 'A' }];
    const result = applyMarks(marks, 0, 4, 'bold', false, { clock: 3, client_id: 'B' });
    assert.deepEqual(result, [
        { start: 0, end: 2, key: 'bold', value: null, clock: 3, client_id: 'B' },
        { start: 2, end: 6, key: 'bold', value: true, clock: 5, client_id: 'A' },
    ]);

    const withItalic = [{ start: 0, end: 4, key: 'italic', value: true, clock: 1 }];
    assert.deepEqual(applyMarks(withItalic, 1, 2, 'bold', true, { clock: 1 }), [
        { start: 0, end: 4, key: 'italic', value: true, clock: 1 },
        { start: 1, end: 2, key: 'bold', value: true, clock: 1 },
    ]);
});

test('applyMarks floors positions and omits trivial clock metadata', () => {
    assert.deepEqual(applyMarks([], 1.7, '3.2', 'bold', true), [
        { start: 1, end: 3, key: 'bold', value: true },
    ]);
});

// === diffMarksForBlock ===

test('diffMarksForBlock emits nothing when the visible marks did not change', () => {
    const oldBlock = block('b1', 'text', [{ start: 0, end: 2, key: 'bold', value: true, clock: 1 }]);
    const newBlock = block('b1', 'text', [{ start: 0, end: 2, key: 'bold', value: true, clock: 9, client_id: 'Z' }]);
    assert.deepEqual(diffMarksForBlock(oldBlock, newBlock), []);
});

test('diffMarksForBlock merges adjacent changed runs into one set_marks op', () => {
    const oldBlock = block('b1', 'text', [{ start: 0, end: 1, key: 'bold', value: 'a', clock: 1 }]);
    const newBlock = block('b1', 'text', [{ start: 0, end: 2, key: 'bold', value: 'b', clock: 2 }]);
    assert.deepEqual(diffMarksForBlock(oldBlock, newBlock), [
        { op_type: 'set_marks', block_id: 'b1', start: 0, end: 2, key: 'bold', value: 'b' },
    ]);
});

test('diffMarksForBlock emits a clearing op for a removed mark and an add op for a new one', () => {
    const oldBlock = block('b1', 'text', [{ start: 0, end: 2, key: 'bold', value: true, clock: 1 }]);
    const newBlock = block('b1', 'text', [{ start: 1, end: 3, key: 'italic', value: true, clock: 2 }]);
    const ops = diffMarksForBlock(oldBlock, newBlock);
    assert.deepEqual(
        ops.filter((o) => o.key === 'bold'),
        [{ op_type: 'set_marks', block_id: 'b1', start: 0, end: 2, key: 'bold', value: null }],
    );
    assert.deepEqual(
        ops.filter((o) => o.key === 'italic'),
        [{ op_type: 'set_marks', block_id: 'b1', start: 1, end: 3, key: 'italic', value: true }],
    );
});

test('diffMarksForBlock compares object mark values by content, not identity', () => {
    const note = { type: 'note', id: '7', text: 'remember' };
    const oldBlock = block('b1', 'text', [{ start: 0, end: 3, key: 'note', value: note, clock: 1 }]);
    const newBlock = block('b1', 'text', [{ start: 0, end: 3, key: 'note', value: { ...note }, clock: 1 }]);
    assert.deepEqual(diffMarksForBlock(oldBlock, newBlock), [], 'an equal note payload is not a formatting change');

    newBlock.marks = [{ start: 0, end: 3, key: 'note', value: { ...note, text: 'changed' }, clock: 2 }];
    assert.deepEqual(diffMarksForBlock(oldBlock, newBlock), [
        { op_type: 'set_marks', block_id: 'b1', start: 0, end: 3, key: 'note', value: { type: 'note', id: '7', text: 'changed' } },
    ]);
});

test('diffMarksForBlock shifts old marks through the concurrent text edit before diffing', () => {
    // The client inserted "X" at 2 and its marks moved with the text: that is
    // a text edit, not a formatting edit, so no set_marks op may be emitted.
    const oldBlock = block('b1', 'ab', [{ start: 0, end: 2, key: 'bold', value: true, clock: 1 }]);
    const newBlock = block('b1', 'aXb', [
        { start: 0, end: 1, key: 'bold', value: true, clock: 1 },
        { start: 2, end: 3, key: 'bold', value: true, clock: 1 },
    ]);
    assert.deepEqual(diffMarksForBlock(oldBlock, newBlock, [1, 'X', 1]), []);
});

// === applyOp: marks follow text and set_marks applies to the block ===

test('applyOp shifts a block\'s marks when a text op deletes inside them', () => {
    const doc = docWithBlocks([block('b1', 'hello', [{ start: 0, end: 5, key: 'bold', value: true, clock: 1 }])]);
    applyOp(doc, { op_type: 'text', block_id: 'b1', ops: [1, -2, 3] });
    assert.equal(doc.blocks[0].content, 'hlo');
    assert.deepEqual(doc.blocks[0].marks, [{ start: 0, end: 3, key: 'bold', value: true, clock: 1 }]);
});

test('applyOp applies set_marks, ignores unknown blocks and unknown op types', () => {
    const doc = docWithBlocks([block('b1', 'hello', [])]);
    applyOp(doc, { op_type: 'set_marks', block_id: 'b1', start: 1, end: 3, key: 'bold', value: true, clock: 2, client_id: 'A' });
    assert.deepEqual(doc.blocks[0].marks, [{ start: 1, end: 3, key: 'bold', value: true, clock: 2, client_id: 'A' }]);

    applyOp(doc, { op_type: 'set_marks', block_id: 'missing', start: 0, end: 1, key: 'bold', value: true });
    applyOp(doc, { op_type: 'set_marks', block_id: 'b1', start: 1, end: 3, key: 'bold', value: false, clock: 3, client_id: 'B' });
    assert.deepEqual(visibleMarks(doc.blocks[0].marks), [], 'value false is stored as a clear tombstone');

    applyOp(doc, { op_type: 'future_op', block_id: 'b1' });
    assert.equal(doc.blocks[0].content, 'hello', 'an unknown op type is a no-op');
});

test('applyOps applies ops in order and replace_all normalizes the incoming blocks', () => {
    const doc = docWithBlocks([block('b1', 'hello', [{ start: 0, end: 5, key: 'bold', value: true }])]);
    applyOps(doc, [
        { op_type: 'text', block_id: 'b1', ops: ['!', 5] },
        { op_type: 'replace_all', blocks: [{ id: 'z', type: 'heading1', content: 'Z', marks: [{ start: 0, end: 1, key: 'italic', value: true }] }] },
    ]);
    assert.deepEqual(doc.blocks, [{
        id: 'z',
        type: 'heading1',
        content: 'Z',
        styles: {},
        marks: [{ start: 0, end: 1, key: 'italic', value: true }],
    }]);
});

test('clampIndex bounds hostile and non-numeric indexes', () => {
    assert.equal(clampIndex(NaN, 5), 0);
    assert.equal(clampIndex(Infinity, 5), 0);
    assert.equal(clampIndex(-1, 5), 0);
    assert.equal(clampIndex(9, 5), 5);
    assert.equal(clampIndex('3', 5), 3);
    assert.equal(clampIndex(undefined, 5), 0);
});

// === transform: mark/text splitting and structural branches ===

const TEXT = { op_type: 'text', block_id: 'b1', ops: [2, 'X', 3] };
const MARKS = { op_type: 'set_marks', block_id: 'b1', start: 1, end: 4, key: 'bold', value: true, clock: 2, client_id: 'A' };

test('transform splits a set_marks op around a concurrent insertion in the same block', () => {
    const [aPrimes, bPrimes] = transform(MARKS, TEXT, docWithBlocks([block('b1', 'hello')]));
    assert.deepEqual(aPrimes, [
        { op_type: 'set_marks', block_id: 'b1', start: 1, end: 2, key: 'bold', value: true, clock: 2, client_id: 'A' },
        { op_type: 'set_marks', block_id: 'b1', start: 3, end: 5, key: 'bold', value: true, clock: 2, client_id: 'A' },
    ]);
    assert.deepEqual(bPrimes, [TEXT], 'marks never change the text op');
});

test('transform splits the marks when the text op is the first argument', () => {
    const [aPrimes, bPrimes] = transform(TEXT, MARKS, docWithBlocks([block('b1', 'hello')]));
    assert.deepEqual(aPrimes, [TEXT]);
    assert.equal(bPrimes.length, 2, 'the mark op is split');
    assert.deepEqual(bPrimes.map((o) => [o.start, o.end]), [[1, 2], [3, 5]]);
});

test('transform leaves marks and text alone on different blocks', () => {
    const otherText = { op_type: 'text', block_id: 'b2', ops: [1, 'X', 4] };
    assert.deepEqual(transform(MARKS, otherText, docWithBlocks([block('b1', 'hello'), block('b2', 'world')])), [[MARKS], [otherText]]);
    assert.deepEqual(transform(otherText, MARKS, docWithBlocks([block('b1', 'hello'), block('b2', 'world')])), [[otherText], [MARKS]]);
});

test('transform drops a mark op when its block is deleted concurrently', () => {
    const del = { op_type: 'del_block', block_id: 'b1' };
    const base = docWithBlocks([block('b1', 'hello')]);
    assert.deepEqual(transform(MARKS, del, base), [[], [del]]);
    assert.deepEqual(transform(del, MARKS, base), [[del], []]);
});

test('transform treats marks as commuting with non-text structural ops', () => {
    const ins = { op_type: 'ins_block', index: 1, block: block('b2', 'B') };
    const style = { op_type: 'set_style', block_id: 'b1', styles: { color: 'red' } };
    const base = docWithBlocks([block('b1', 'hello')]);
    assert.deepEqual(transform(MARKS, ins, base), [[MARKS], [ins]]);
    assert.deepEqual(transform(ins, MARKS, base), [[ins], [MARKS]]);
    assert.deepEqual(transform(MARKS, style, base), [[MARKS], [style]]);
    assert.deepEqual(transform(style, MARKS, base), [[style], [MARKS]]);
    assert.deepEqual(transform(MARKS, { ...MARKS, clock: 3 }, base), [[MARKS], [{ ...MARKS, clock: 3 }]], 'two mark ops commute');
});

test('transform handles noops and replace_all before any type dispatch', () => {
    const text = TEXT;
    assert.deepEqual(transform({ op_type: 'noop' }, text, docWithBlocks([block('b1', 'hello')])), [[], [text]]);
    assert.deepEqual(transform(text, { op_type: 'noop' }, docWithBlocks([block('b1', 'hello')])), [[text], []]);
    assert.deepEqual(transform({ op_type: 'text', block_id: 'b1', ops: [5] }, text, docWithBlocks([block('b1', 'hello')])), [[], [text]]);

    const replace = { op_type: 'replace_all', blocks: [block('z', 'Z')] };
    assert.deepEqual(transform(replace, text, docWithBlocks([block('b1', 'hello')])), [[replace], []]);
    assert.deepEqual(transform(text, replace, docWithBlocks([block('b1', 'hello')])), [[], [replace]]);
});

test('transform orders concurrent block inserts deterministically', () => {
    const base = docWithBlocks([block('a', 'A'), block('b', 'B')]);
    const a = { op_type: 'ins_block', index: 1, block: block('x', 'X'), clock: 1, client_id: 'a' };
    const b = { op_type: 'ins_block', index: 1, block: block('y', 'Y'), clock: 2, client_id: 'b' };
    const [aPrimes, bPrimes] = transform(a, b, base);
    assert.equal(aPrimes[0].index, 1, 'the lower clock keeps its index');
    assert.equal(bPrimes[0].index, 2, 'the higher clock is pushed down');

    const c = { op_type: 'ins_block', index: 0, block: block('p', 'P') };
    const d = { op_type: 'ins_block', index: 2, block: block('q', 'Q') };
    assert.deepEqual(transform(c, d, base), [[c], [{ ...d, index: 3 }]]);
    assert.deepEqual(transform(d, c, base), [[{ ...d, index: 3 }], [c]]);
});

test('transform shifts block indexes around a concurrent block delete', () => {
    const base = docWithBlocks([block('a', 'A'), block('b', 'B'), block('c', 'C')]);
    const ins = { op_type: 'ins_block', index: 2, block: block('x', 'X') };
    const delA = { op_type: 'del_block', block_id: 'a' };
    assert.deepEqual(transform(ins, delA, base), [[{ ...ins, index: 1 }], [delA]]);
    assert.deepEqual(transform(delA, ins, base), [[delA], [{ ...ins, index: 1 }]]);

    const delMissing = { op_type: 'del_block', block_id: 'nope' };
    assert.deepEqual(transform(ins, delMissing, base), [[ins], [delMissing]]);
    assert.deepEqual(transform(delMissing, ins, base), [[delMissing], [ins]]);
});

test('transform drops a concurrent delete of the same block', () => {
    const del = { op_type: 'del_block', block_id: 'a' };
    assert.deepEqual(transform(del, del, docWithBlocks([block('a', 'A')])), [[], []]);
    const delB = { op_type: 'del_block', block_id: 'b' };
    assert.deepEqual(transform(del, delB, docWithBlocks([block('a', 'A'), block('b', 'B')])), [[del], [delB]]);
});

test('transform keeps text ops paired with a block delete of a different block', () => {
    const base = docWithBlocks([block('b1', 'hello'), block('b2', 'world')]);
    const del = { op_type: 'del_block', block_id: 'b2' };
    assert.deepEqual(transform(TEXT, del, base), [[TEXT], [del]]);
    assert.deepEqual(transform(del, TEXT, base), [[del], [TEXT]]);
});

// === convergence: a mark edit and a text edit applied in either order ===

test('a mark edit and a concurrent text edit converge when applied in either order', () => {
    const base = docWithBlocks([block('b1', 'hello', [{ start: 0, end: 2, key: 'italic', value: true, clock: 1 }])]);
    const markOp = { op_type: 'set_marks', block_id: 'b1', start: 1, end: 4, key: 'bold', value: true, clock: 2, client_id: 'A' };
    const textOp = { op_type: 'text', block_id: 'b1', ops: [3, 'X', 2], clock: 1, client_id: 'B' };

    const [aPrimes, bPrimes] = transform(markOp, textOp, base);

    const left = cloneDoc(base);
    applyOp(left, markOp);
    applyOps(left, bPrimes);

    const right = cloneDoc(base);
    applyOp(right, textOp);
    applyOps(right, aPrimes);

    assert.deepEqual(left.blocks, right.blocks);
    assert.equal(left.blocks[0].content, 'helXlo');
});

test('two concurrent mark edits with distinct clocks converge regardless of arrival order', () => {
    const base = docWithBlocks([block('b1', 'hello')]);
    const set = { op_type: 'set_marks', block_id: 'b1', start: 0, end: 3, key: 'bold', value: true, clock: 1, client_id: 'A' };
    const clear = { op_type: 'set_marks', block_id: 'b1', start: 1, end: 4, key: 'bold', value: null, clock: 2, client_id: 'B' };

    const [aPrimes, bPrimes] = transform(set, clear, base);

    const left = cloneDoc(base);
    applyOp(left, set);
    applyOps(left, bPrimes);

    const right = cloneDoc(base);
    applyOp(right, clear);
    applyOps(right, aPrimes);

    assert.deepEqual(left.blocks, right.blocks);
    assert.deepEqual(visibleMarks(left.blocks[0].marks), [{ start: 0, end: 1, key: 'bold', value: true }],
        'the higher-clock clear wins everywhere it overlaps, but cannot clear text it never covered');
});

test('applyMarks sorts multiple overlapping intervals before filling gaps', () => {
    const marks = [
        { start: 0, end: 2, key: 'bold', value: true, clock: 1 },
        { start: 4, end: 6, key: 'bold', value: true, clock: 1 },
    ];
    assert.deepEqual(applyMarks(marks, 0, 6, 'bold', true, { clock: 5 }), [
        { start: 0, end: 6, key: 'bold', value: true, clock: 5 },
    ], 'the newer set wins both overlaps and the gap, then normalizes into one range');
});

test('makeBlock fills defaults and stringifies content', () => {
    const empty = makeBlock();
    assert.equal(empty.type, 'paragraph');
    assert.equal(empty.content, '');
    assert.deepEqual(empty.styles, {});
    assert.equal(typeof empty.id, 'string');
    assert.ok(empty.id.length > 0);

    const styled = makeBlock('heading1', 42, { color: 'red' });
    assert.equal(styled.type, 'heading1');
    assert.equal(styled.content, '42');
    assert.deepEqual(styled.styles, { color: 'red' });
});

test('transform leaves block indexes alone when an insert precedes the deleted block', () => {
    const base = docWithBlocks([block('a', 'A'), block('b', 'B'), block('c', 'C')]);
    const ins = { op_type: 'ins_block', index: 0, block: block('x', 'X') };
    const del = { op_type: 'del_block', block_id: 'b' };
    assert.deepEqual(transform(ins, del, base), [[ins], [del]]);
    assert.deepEqual(transform(del, ins, base), [[del], [ins]]);
});

test('transform falls through to identity for set_type vs set_style', () => {
    const base = docWithBlocks([block('b1', 'hello')]);
    const type = { op_type: 'set_type', block_id: 'b1', type: 'heading1' };
    const style = { op_type: 'set_style', block_id: 'b1', styles: { color: 'red' } };
    assert.deepEqual(transform(type, style, base), [[type], [style]]);
    assert.deepEqual(transform(style, type, base), [[style], [type]]);
});

test('genId falls back to a local unique id when crypto.randomUUID is unavailable', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
        const first = genId();
        assert.match(first, /^blk-[a-z0-9]+-\d+-[a-z0-9]+$/, 'a non-secure context still gets a usable id');
        assert.notEqual(genId(), first, 'the counter keeps fallback ids unique within a session');
    } finally {
        if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
        else delete globalThis.crypto;
    }
});
