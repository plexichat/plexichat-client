// Structural (block-level) transforms and the top-level ``transform``.

import { transformTextOps } from './text.js';
import { blockIndex, compareClock, isNoop, shiftMarkRange } from './model.js';

function transformInsBlockInsBlock(a, b) {
    const aIndex = Number(a.index) || 0;
    const bIndex = Number(b.index) || 0;
    if (aIndex < bIndex) {
        return [a, Object.assign({}, b, { index: bIndex + 1 })];
    }
    if (aIndex > bIndex) {
        return [Object.assign({}, a, { index: aIndex + 1 }), b];
    }
    if (compareClock(a, b) < 0) {
        return [a, Object.assign({}, b, { index: bIndex + 1 })];
    }
    return [Object.assign({}, a, { index: aIndex + 1 }), b];
}

function transformInsBlockDelBlock(a, b, base) {
    const deletedIndex = blockIndex(base, b.block_id);
    if (deletedIndex === -1) return [a, b];
    const aIndex = Number(a.index) || 0;
    if (aIndex > deletedIndex) {
        return [Object.assign({}, a, { index: aIndex - 1 }), b];
    }
    return [a, b];
}

function transformDelBlockInsBlock(a, b, base) {
    const deletedIndex = blockIndex(base, a.block_id);
    if (deletedIndex === -1) return [a, b];
    const bIndex = Number(b.index) || 0;
    if (deletedIndex < bIndex) {
        return [a, Object.assign({}, b, { index: bIndex - 1 })];
    }
    return [a, b];
}

/** Split a ``set_marks`` op through a text op, returning 0+ ops. */
function splitMarksOp(op, components) {
    return shiftMarkRange(op.start, op.end, components).map(function ([s, e]) {
        return Object.assign({}, op, { start: s, end: e });
    });
}

/**
 * Transform two concurrent ops that are both defined on ``base``.
 *
 * Returns ``[a', b']`` where ``a'`` applies after ``b`` and ``b'`` applies
 * after ``a``, preserving the OT convergence property.
 *
 * Transform returns *lists* of ops ([aList, bList]) rather than single ops
 * because a ``set_marks`` op splits into several when a concurrent text edit
 * inserts inside its range (the inserted text carries no mark).
 */
export function transform(a, b, base) {
    if (isNoop(a)) return [[], [b]];
    if (isNoop(b)) return [[a], []];

    if (a.op_type === "replace_all") return [[a], []];
    if (b.op_type === "replace_all") return [[], [b]];

    // Text vs text.
    if (a.op_type === "text" && b.op_type === "text") {
        if (a.block_id !== b.block_id) return [[a], [b]];
        // ot.js's transform prefers the first argument for same-position
        // inserts, so order the arguments by the Lamport (clock, client_id)
        // tiebreak to make concurrent inserts converge regardless of which
        // client receives the other's op first.
        if (compareClock(a, b) > 0) {
            const [opsB, opsA] = transformTextOps(b.ops || [], a.ops || []);
            return [
                [{ op_type: "text", block_id: a.block_id, ops: opsA }],
                [{ op_type: "text", block_id: b.block_id, ops: opsB }],
            ];
        }
        const [opsA, opsB] = transformTextOps(a.ops || [], b.ops || []);
        return [
            [{ op_type: "text", block_id: a.block_id, ops: opsA }],
            [{ op_type: "text", block_id: b.block_id, ops: opsB }],
        ];
    }

    // Text vs structural.
    if (a.op_type === "text" && b.op_type === "del_block") {
        if (a.block_id === b.block_id) return [[], [b]];
        return [[a], [b]];
    }
    if (a.op_type === "del_block" && b.op_type === "text") {
        if (a.block_id === b.block_id) return [[a], []];
        return [[a], [b]];
    }
    if (a.op_type === "text" && b.op_type === "ins_block") return [[a], [b]];
    if (a.op_type === "ins_block" && b.op_type === "text") return [[a], [b]];
    if (a.op_type === "text" && (b.op_type === "set_type" || b.op_type === "set_style")) return [[a], [b]];
    if ((a.op_type === "set_type" || a.op_type === "set_style") && b.op_type === "text") return [[a], [b]];

    // Inline marks vs text: the mark range is split/mapped through the
    // concurrent text op (inserted text is unmarked); the text op itself is
    // unaffected by marks.
    if (a.op_type === "set_marks" && b.op_type === "text") {
        if (a.block_id !== b.block_id) return [[a], [b]];
        return [splitMarksOp(a, b.ops || []), [b]];
    }
    if (a.op_type === "text" && b.op_type === "set_marks") {
        if (a.block_id !== b.block_id) return [[a], [b]];
        return [[a], splitMarksOp(b, a.ops || [])];
    }

    // Inline marks vs structural.
    if (a.op_type === "set_marks" && b.op_type === "del_block") {
        if (a.block_id === b.block_id) return [[], [b]];
        return [[a], [b]];
    }
    if (a.op_type === "del_block" && b.op_type === "set_marks") {
        if (a.block_id === b.block_id) return [[a], []];
        return [[a], [b]];
    }
    if (a.op_type === "set_marks" && b.op_type === "ins_block") return [[a], [b]];
    if (a.op_type === "ins_block" && b.op_type === "set_marks") return [[a], [b]];
    if (a.op_type === "set_marks" && (b.op_type === "set_type" || b.op_type === "set_style")) return [[a], [b]];
    if ((a.op_type === "set_type" || a.op_type === "set_style") && b.op_type === "set_marks") return [[a], [b]];

    // Inline marks vs inline marks: ``applyMarks`` resolves same-key overlap by
    // Lamport clock (order-independent), so two mark ops commute even when they
    // overlap — no splitting is required.
    if (a.op_type === "set_marks" && b.op_type === "set_marks") {
        return [[a], [b]];
    }

    // Structural vs structural.
    if (a.op_type === "ins_block" && b.op_type === "ins_block") {
        const [aP, bP] = transformInsBlockInsBlock(a, b);
        return [[aP], [bP]];
    }
    if (a.op_type === "ins_block" && b.op_type === "del_block") {
        const [aP, bP] = transformInsBlockDelBlock(a, b, base);
        return [[aP], [bP]];
    }
    if (a.op_type === "del_block" && b.op_type === "ins_block") {
        const [aP, bP] = transformDelBlockInsBlock(a, b, base);
        return [[aP], [bP]];
    }
    if (a.op_type === "del_block" && b.op_type === "del_block") {
        if (a.block_id === b.block_id) return [[], []];
        return [[a], [b]];
    }

    // set_type / set_style commute (last-writer-wins by server order).
    return [[a], [b]];
}
