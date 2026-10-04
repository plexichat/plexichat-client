/**
 * Block-level operational transform for PlexiScribe.
 *
 * The document model is an ordered list of blocks:
 *
 *   { blocks: [{ id, type, content, styles }] }
 *
 * ``id`` is a stable, client-generated block identity that survives re-renders
 * and reloads. Text edits address a block by id and are carried as an atomic
 * *text operation* (a list of retain/insert/delete components, the same model
 * used by the well-known ot.js library); structural edits are single ops
 * (``ins_block`` / ``del_block`` / ``set_type`` / ``set_style``).
 *
 * Ops carry an optional ``client_id`` + ``clock`` (Lamport pair) so concurrent
 * edits can be ordered deterministically. ``transform(a, b, base)`` returns
 * ``[a', b']`` such that applying ``a`` then ``b'`` equals applying ``b`` then
 * ``a'`` — the classic OT convergence property exercised by the unit tests.
 *
 * This module is DOM-free so it runs under ``node --test`` as well as in the
 * browser.
 */

let _idCounter = 0;

export function genId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    _idCounter += 1;
    return (
        "blk-" +
        Date.now().toString(36) +
        "-" +
        _idCounter +
        "-" +
        Math.random().toString(36).slice(2, 8)
    );
}

export function makeBlock(type, content, styles) {
    return {
        id: genId(),
        type: type || "paragraph",
        content: content == null ? "" : String(content),
        styles: styles || {},
    };
}

export function normalizeBlock(block) {
    if (!block) return null;
    return {
        id: block.id || genId(),
        type: block.type || "paragraph",
        content: block.content == null ? "" : String(block.content),
        styles: block.styles || {},
        marks: normalizeMarks(block.marks),
    };
}

export function normalizeBlocks(blocks) {
    const out = [];
    (blocks || []).forEach(function (block) {
        const normalized = normalizeBlock(block);
        if (normalized) out.push(normalized);
    });
    return out;
}

export function cloneDoc(doc) {
    const blocks = (doc && doc.blocks) || [];
    return {
        blocks: blocks.map(function (block) {
            return {
                id: block.id,
                type: block.type,
                content: block.content,
                styles: Object.assign({}, block.styles),
                marks: cloneMarks(block.marks),
            };
        }),
    };
}

export function blockIndex(doc, id) {
    const blocks = (doc && doc.blocks) || [];
    for (let i = 0; i < blocks.length; i++) {
        if (blocks[i].id === id) return i;
    }
    return -1;
}

export function findBlock(doc, id) {
    const index = blockIndex(doc, id);
    return index === -1 ? null : doc.blocks[index];
}

export function compareClock(a, b) {
    const ac = Number(a && a.clock) || 0;
    const bc = Number(b && b.clock) || 0;
    if (ac !== bc) return ac < bc ? -1 : 1;
    const aid = String((a && a.client_id) || "");
    const bid = String((b && b.client_id) || "");
    if (aid === bid) return 0;
    return aid < bid ? -1 : 1;
}

function cloneOp(op) {
    return Object.assign({}, op, {
        styles: op.styles ? Object.assign({}, op.styles) : undefined,
        block: op.block
            ? {
                  id: op.block.id,
                  type: op.block.type,
                  content: op.block.content,
                  styles: Object.assign({}, op.block.styles),
                  marks: cloneMarks(op.block.marks),
              }
            : undefined,
        ops: op.ops ? op.ops.slice() : undefined,
    });
}

export function isNoop(op) {
    if (!op) return true;
    if (op.op_type === "noop") return true;
    if (op.op_type === "text") return isNoopTextOp(op.ops);
    return false;
}

// === Text operations (retain/insert/delete component lists) ===

// Components: positive integer = retain N chars, string = insert, negative
// integer = delete -N chars. Mirrors ot.js's TextOperation representation.

function isRetain(component) {
    return typeof component === "number" && component > 0;
}
function isInsert(component) {
    return typeof component === "string";
}
function isDelete(component) {
    return typeof component === "number" && component < 0;
}

function textBaseLength(components) {
    let length = 0;
    (components || []).forEach(function (component) {
        if (isRetain(component)) length += component;
        else if (isDelete(component)) length += -component;
    });
    return length;
}

export function isNoopTextOp(components) {
    if (!components || components.length === 0) return true;
    return components.length === 1 && isRetain(components[0]);
}

/** Apply retain/insert/delete components to a string, returning the result. */
export function applyTextComponents(str, components) {
    const parts = [];
    let index = 0;
    (components || []).forEach(function (component) {
        if (isRetain(component)) {
            parts.push(str.slice(index, index + component));
            index += component;
        } else if (isInsert(component)) {
            parts.push(component);
        } else {
            index += -component;
        }
    });
    return parts.join("");
}

/**
 * Build a component list from a diff between two strings (the common
 * prefix/suffix are retained; the middle is deleted then inserted).
 */
export function diffTextComponents(oldText, newText) {
    const oldStr = oldText == null ? "" : String(oldText);
    const newStr = newText == null ? "" : String(newText);
    if (oldStr === newStr) return [];

    let start = 0;
    while (start < oldStr.length && start < newStr.length && oldStr[start] === newStr[start]) {
        start++;
    }
    let oldEnd = oldStr.length;
    let newEnd = newStr.length;
    while (oldEnd > start && newEnd > start && oldStr[oldEnd - 1] === newStr[newEnd - 1]) {
        oldEnd--;
        newEnd--;
    }

    const components = [];
    if (start > 0) components.push(start);
    if (oldEnd > start) components.push(-(oldEnd - start));
    if (newEnd > start) components.push(newStr.slice(start, newEnd));
    const suffix = oldStr.length - oldEnd;
    if (suffix > 0) components.push(suffix);
    return components;
}

/** Build a text op targeting one block from retain/insert/delete components. */
export function makeTextOp(blockId, components) {
    return { op_type: "text", block_id: blockId, ops: components || [] };
}

/**
 * Transform two concurrent text operations (port of ot.js's TextOperation
 * transform). Both must have the same base length. Returns [opsA', opsB'].
 */
export function transformTextOps(opsA, opsB) {
    if (textBaseLength(opsA) !== textBaseLength(opsB)) {
        throw new Error("Both operations have to have the same base length");
    }
    const primeA = [];
    const primeB = [];
    let i1 = 0;
    let i2 = 0;
    let op1 = opsA[i1++];
    let op2 = opsB[i2++];

    for (;;) {
        if (op1 === undefined && op2 === undefined) break;

        if (isInsert(op1)) {
            primeA.push(op1);
            primeB.push(op1.length); // retain over the insert
            op1 = opsA[i1++];
            continue;
        }
        if (isInsert(op2)) {
            primeA.push(op2.length);
            primeB.push(op2);
            op2 = opsB[i2++];
            continue;
        }
        if (op1 === undefined || op2 === undefined) {
            throw new Error("The two operations aren't compatible");
        }

        let minl;
        if (isRetain(op1) && isRetain(op2)) {
            if (op1 > op2) {
                minl = op2;
                op1 -= op2;
                op2 = opsB[i2++];
            } else if (op1 === op2) {
                minl = op2;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = op1;
                op2 -= op1;
                op1 = opsA[i1++];
            }
            primeA.push(minl);
            primeB.push(minl);
        } else if (isDelete(op1) && isDelete(op2)) {
            if (-op1 > -op2) {
                op1 -= op2;
                op2 = opsB[i2++];
            } else if (op1 === op2) {
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                op2 -= op1;
                op1 = opsA[i1++];
            }
        } else if (isDelete(op1) && isRetain(op2)) {
            if (-op1 > op2) {
                minl = op2;
                op1 += op2;
                op2 = opsB[i2++];
            } else if (-op1 === op2) {
                minl = op2;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = -op1;
                op2 += op1;
                op1 = opsA[i1++];
            }
            primeA.push(-minl);
        } else if (isRetain(op1) && isDelete(op2)) {
            if (op1 > -op2) {
                minl = -op2;
                op1 += op2;
                op2 = opsB[i2++];
            } else if (op1 === -op2) {
                minl = op1;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = op1;
                op2 += op1;
                op1 = opsA[i1++];
            }
            primeB.push(-minl);
        } else {
            throw new Error("The two operations aren't compatible");
        }
    }
    return [primeA, primeB];
}

// === Inline mark ranges (rich text within a block) ===
//
// A block's ``marks`` is an ordered list of single-key ranges:
//
//   { start, end, key, value, clock, client_id }
//
// ``key`` is one of the inline mark names (``bold``, ``italic``, ``underline``,
// ``strike``, ``superscript``, ``subscript``, ``color``, ``highlight``,
// ``font``, ``size``, ``link``). ``value`` is truthy for boolean marks and a
// string for value marks; a null value is a tombstone (an explicit clear).
//
// ``clock``/``client_id`` record the Lamport identity of the op that last set
// the mark. ``applyMarks`` resolves concurrent same-key edits by highest
// clock, which makes mark edits converge regardless of the order they arrive
// in — the property the text OT already guarantees for characters.

/** Normalize a single mark range; returns null when it is degenerate. */
export function normalizeMark(mark) {
    if (!mark || mark.key == null) return null;
    const start = Number(mark.start) || 0;
    const end = Number(mark.end) || 0;
    if (!(end > start)) return null;
    const value = mark.value;
    const out = {
        start,
        end,
        key: String(mark.key),
        value: value === true ? true : value,
    };
    // ``clock``/``client_id`` are live conflict-resolution metadata; only
    // record them when they are non-trivial (Lamport clocks start at 1), so
    // marks diffed from the DOM and persisted marks stay clock-free.
    if (mark.clock != null && Number(mark.clock) > 0) out.clock = Number(mark.clock);
    if (mark.client_id != null && String(mark.client_id) !== "") out.client_id = String(mark.client_id);
    return out;
}

/**
 * Sort, de-duplicate, and merge a mark list into a canonical form. Adjacent
 * (or overlapping) ranges that share the same key, value, and Lamport
 * identity are coalesced; ranges from different ops are kept distinct so
 * per-position clock resolution stays exact.
 */
export function normalizeMarks(marks) {
    const list = (marks || [])
        .map(normalizeMark)
        .filter(Boolean)
        .sort(function (a, b) {
            if (a.start !== b.start) return a.start - b.start;
            if (a.key !== b.key) return a.key < b.key ? -1 : 1;
            return a.end - b.end || compareClock(b, a);
        });
    const merged = [];
    for (const m of list) {
        const prev = merged[merged.length - 1];
        if (
            prev &&
            prev.key === m.key &&
            prev.value === m.value &&
            prev.end >= m.start &&
            compareClock(prev, m) === 0
        ) {
            prev.end = Math.max(prev.end, m.end);
        } else {
            merged.push(Object.assign({}, m));
        }
    }
    return merged;
}

function cloneMarks(marks) {
    return (marks || []).map(function (m) {
        return Object.assign({}, m);
    });
}

/** Return only the marks that produce visible formatting (drop tombstones
 * and the live clock/client_id metadata), merging adjacent/overlapping
 * same-key same-value ranges that differ only by clock. */
export function visibleMarks(marks) {
    const visible = normalizeMarks(marks)
        .filter(function (m) {
            return m.value != null && m.value !== false;
        })
        .map(function (m) {
            return { start: m.start, end: m.end, key: m.key, value: m.value };
        });
    const merged = [];
    for (const m of visible) {
        const prev = merged[merged.length - 1];
        if (prev && prev.key === m.key && prev.value === m.value && prev.end >= m.start) {
            prev.end = Math.max(prev.end, m.end);
        } else {
            merged.push(Object.assign({}, m));
        }
    }
    return merged;
}

/**
 * Apply a single mark key/value over [start, end), resolving any overlap with
 * the same key by Lamport clock (highest clock wins; ties by client id).
 * Clearing (``value`` null) is recorded as a tombstone so a concurrent
 * lower-clock set cannot resurrect the mark on another client.
 */
export function applyMarks(marks, start, end, key, value, meta) {
    const s = Math.floor(Number(start) || 0);
    const e = Math.floor(Number(end) || 0);
    const clock = meta && meta.clock != null ? Number(meta.clock) || 0 : 0;
    const clientId = meta && meta.client_id != null ? String(meta.client_id) : "";
    // A null/false value is an explicit clear, recorded as a tombstone so a
    // concurrent lower-clock set cannot resurrect the mark on another client.
    const storedValue = value === false ? null : value;

    const result = [];
    const existing = normalizeMarks(marks);

    // Split existing same-key ranges around [s, e); the overlapping portion
    // resolves by Lamport clock (highest clock wins, ties by client id).
    for (const m of existing) {
        if (m.key !== key) {
            result.push(Object.assign({}, m));
            continue;
        }
        if (m.end <= s || m.start >= e) {
            result.push(Object.assign({}, m));
            continue;
        }
        if (m.start < s) {
            result.push(Object.assign({}, m, { end: s }));
        }
        const overStart = Math.max(s, m.start);
        const overEnd = Math.min(e, m.end);
        const incoming = { clock, client_id: clientId };
        const winner = compareClock(incoming, m) >= 0
            ? { clock, client_id: clientId, value: storedValue }
            : { clock: m.clock, client_id: m.client_id, value: m.value };
        result.push({ start: overStart, end: overEnd, key, value: winner.value, clock: winner.clock, client_id: winner.client_id });
        if (m.end > e) {
            result.push(Object.assign({}, m, { start: e }));
        }
    }

    // Cover the remainder of [s, e) (gaps no same-key mark touches) with the
    // incoming value — including a tombstone for clears — so the whole range
    // records the incoming op's clock.
    const intervals = [];
    for (const m of existing) {
        if (m.key !== key) continue;
        const cs = Math.max(s, m.start);
        const ce = Math.min(e, m.end);
        if (ce > cs) intervals.push([cs, ce]);
    }
    intervals.sort(function (a, b) {
        return a[0] - b[0];
    });
    let cursor = s;
    for (const [cs, ce] of intervals) {
        if (cs > cursor) {
            result.push({ start: cursor, end: cs, key, value: storedValue, clock, client_id: clientId });
        }
        if (ce > cursor) cursor = ce;
    }
    if (cursor < e) {
        result.push({ start: cursor, end: e, key, value: storedValue, clock, client_id: clientId });
    }

    return normalizeMarks(result);
}

/**
 * Map a single boundary position (a caret, or one edge of a mark range)
 * through a retain/insert/delete component list.
 *
 * ``isStart`` selects the boundary convention: a mark *start* is pushed right
 * by an insert at or before it (the inserted text is not covered), while a
 * mark *end* is pushed right only by an insert strictly before it.
 */
export function transformBoundary(pos, components, isStart) {
    let result = 0;
    let index = 0;
    for (const c of components || []) {
        if (isRetain(c)) {
            if (pos < index + c) {
                return result + (pos - index);
            }
            result += c;
            index += c;
        } else if (isInsert(c)) {
            const len = c.length;
            if (isStart) {
                if (index <= pos) result += len;
            } else if (index < pos) {
                result += len;
            }
        } else {
            const del = -c;
            if (pos < index + del) {
                // boundary inside the deleted span: collapse to deletion start
                return result;
            }
            // Deletion entirely before the boundary: the deleted characters
            // contribute nothing to the output, so only ``index`` advances.
            index += del;
        }
    }
    return result;
}

/**
 * Map a mark range [start, end) through a text op's component list, splitting
 * around insertions (inserted text carries no mark) and dropping deleted
 * portions. Returns an array of [s, e) output ranges, possibly empty.
 */
export function shiftMarkRange(start, end, components) {
    const ranges = [];
    let newIndex = 0;
    let oldIndex = 0;
    for (const c of components || []) {
        if (isRetain(c)) {
            const rs = Math.max(start, oldIndex);
            const re = Math.min(end, oldIndex + c);
            if (re > rs) {
                ranges.push([newIndex + (rs - oldIndex), newIndex + (re - oldIndex)]);
            }
            newIndex += c;
            oldIndex += c;
        } else if (isInsert(c)) {
            // Inserted text maps to no source position, so it is excluded
            // from the output range (marks split around it).
            newIndex += c.length;
        } else {
            // Deleted text maps to no output position.
            oldIndex += -c;
        }
    }
    return ranges;
}

/** Shift every mark range through a text op's component list (splitting). */
export function shiftMarksThroughText(marks, components) {
    const out = [];
    for (const m of normalizeMarks(marks)) {
        for (const [s, e] of shiftMarkRange(m.start, m.end, components)) {
            out.push(Object.assign({}, m, { start: s, end: e }));
        }
    }
    return normalizeMarks(out);
}

/** Split a ``set_marks`` op through a text op, returning 0+ ops. */
function splitMarksOp(op, components) {
    return shiftMarkRange(op.start, op.end, components).map(function ([s, e]) {
        return Object.assign({}, op, { start: s, end: e });
    });
}

function collectRanges(marks, key) {
    return normalizeMarks(marks)
        .filter(function (m) {
            return m.key === key && m.value != null && m.value !== false;
        })
        .map(function (m) {
            return { start: m.start, end: m.end, value: m.value };
        });
}

function valueAt(ranges, pos) {
    for (const r of ranges) {
        if (pos >= r.start && pos < r.end) return r.value;
    }
    return null;
}

// Value equality that treats mark value objects (e.g. a ``note`` mark's
// {type,id,text,number} payload) by deep equality, so a note whose content
// did not change is not re-emitted as a spurious set_marks op on every edit.
function valuesEqual(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a === "object" || typeof b === "object") {
        return JSON.stringify(a) === JSON.stringify(b);
    }
    return false;
}

/**
 * Diff the visible marks of one block (old vs new), emitting ``set_marks``
 * ops for each maximal run where a mark key's value changed. ``textComponents``
 * (the block's concurrent text edit) is applied to the old marks first so a
 * plain keystroke does not masquerade as a formatting change.
 */
export function diffMarksForBlock(oldBlock, newBlock, textComponents) {
    const oldVisible = textComponents && textComponents.length
        ? visibleMarks(shiftMarksThroughText(oldBlock.marks, textComponents))
        : visibleMarks(oldBlock.marks);
    const newVisible = visibleMarks(newBlock.marks);

    const keys = new Set();
    for (const m of oldVisible) keys.add(m.key);
    for (const m of newVisible) keys.add(m.key);

    const ops = [];
    for (const key of keys) {
        const oldRanges = collectRanges(oldVisible, key);
        const newRanges = collectRanges(newVisible, key);
        const bounds = new Set();
        for (const r of oldRanges) {
            bounds.add(r.start);
            bounds.add(r.end);
        }
        for (const r of newRanges) {
            bounds.add(r.start);
            bounds.add(r.end);
        }
        const sorted = Array.from(bounds).sort(function (a, b) {
            return a - b;
        });
        for (let i = 0; i < sorted.length; i++) {
            const s = sorted[i];
            const e = sorted[i + 1];
            if (e == null || e <= s) continue;
            const oldVal = valueAt(oldRanges, s);
            const newVal = valueAt(newRanges, s);
            if (valuesEqual(oldVal, newVal)) continue;
            const last = ops[ops.length - 1];
            if (
                last &&
                last.op_type === "set_marks" &&
                last.block_id === newBlock.id &&
                last.key === key &&
                last.end === s &&
                (last.value == null ? newVal == null : valuesEqual(last.value, newVal))
            ) {
                last.end = e;
            } else {
                ops.push({
                    op_type: "set_marks",
                    block_id: newBlock.id,
                    start: s,
                    end: e,
                    key,
                    value: newVal == null ? null : newVal,
                });
            }
        }
    }
    return ops;
}

// === Structural transforms (block level) ===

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

/**
 * Transform two concurrent ops that are both defined on ``base``.
 *
 * Returns ``[a', b']`` where ``a'`` applies after ``b`` and ``b'`` applies
 * after ``a``, preserving the OT convergence property.
 */
// Transform returns *lists* of ops ([aList, bList]) rather than single ops
// because a ``set_marks`` op splits into several when a concurrent text edit
// inserts inside its range (the inserted text carries no mark).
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

/**
 * Apply a single op to ``doc`` (mutating it) and return the doc.
 */
export function applyOp(doc, op) {
    if (!doc || !op || isNoop(op)) return doc;
    const blocks = doc.blocks || (doc.blocks = []);

    switch (op.op_type) {
        case "text": {
            const block = findBlock(doc, op.block_id);
            if (!block) return doc;
            block.content = applyTextComponents(block.content, op.ops || []);
            block.marks = shiftMarksThroughText(block.marks, op.ops || []);
            return doc;
        }
        case "ins_block": {
            const block = normalizeBlock(op.block);
            if (!block) return doc;
            const index = clampIndex(Number(op.index) || 0, blocks.length);
            blocks.splice(index, 0, block);
            return doc;
        }
        case "del_block": {
            const index = blockIndex(doc, op.block_id);
            if (index !== -1) blocks.splice(index, 1);
            return doc;
        }
        case "set_type": {
            const block = findBlock(doc, op.block_id);
            if (block) block.type = op.type || "paragraph";
            return doc;
        }
        case "set_style": {
            const block = findBlock(doc, op.block_id);
            if (block) block.styles = Object.assign({}, block.styles, op.styles || {});
            return doc;
        }
        case "set_marks": {
            const block = findBlock(doc, op.block_id);
            if (!block) return doc;
            block.marks = applyMarks(
                block.marks,
                op.start,
                op.end,
                op.key,
                op.value,
                op
            );
            return doc;
        }
        case "replace_all": {
            doc.blocks = normalizeBlocks(op.blocks);
            return doc;
        }
        default:
            return doc;
    }
}

export function applyOps(doc, ops) {
    (ops || []).forEach(function (op) {
        applyOp(doc, op);
    });
    return doc;
}

function clampIndex(index, max) {
    const parsed = Number(index);
    if (!Number.isFinite(parsed)) return 0;
    if (parsed < 0) return 0;
    if (parsed > max) return max;
    return parsed;
}

// === Diff engine (model -> granular ops) ===

function stylesEqual(a, b) {
    const keysA = Object.keys(a || {});
    const keysB = Object.keys(b || {});
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
        if ((a[key] || "") !== (b[key] || "")) return false;
    }
    return true;
}

/**
 * Diff ``oldBlocks`` against ``newBlocks``, producing a minimal ordered list
 * of ops that transforms the old document into the new one. Matching is by
 * stable block id. Blocks present in both are text/type/style-diffed; blocks
 * only in the new list become ``ins_block``; blocks only in the old list
 * become ``del_block``.
 */
export function diffBlocks(oldBlocks, newBlocks) {
    const ops = [];
    const oldList = normalizeBlocks(oldBlocks);
    const newList = normalizeBlocks(newBlocks);

    const oldById = new Map();
    oldList.forEach(function (block) {
        oldById.set(block.id, block);
    });
    const newById = new Map();
    newList.forEach(function (block) {
        newById.set(block.id, block);
    });

    // Deletions: blocks that vanished (in original order).
    oldList.forEach(function (block) {
        if (!newById.has(block.id)) {
            ops.push({ op_type: "del_block", block_id: block.id });
        }
    });

    // Insertions: blocks that appeared, anchored by their index in the new list.
    newList.forEach(function (block, index) {
        if (!oldById.has(block.id)) {
            ops.push({
                op_type: "ins_block",
                index,
                block: {
                    id: block.id,
                    type: block.type,
                    content: block.content,
                    styles: Object.assign({}, block.styles),
                    marks: cloneMarks(block.marks),
                },
            });
        }
    });

    // In-place edits on shared blocks.
    newList.forEach(function (block) {
        const oldBlock = oldById.get(block.id);
        if (!oldBlock) return;
        if (oldBlock.type !== block.type) {
            ops.push({ op_type: "set_type", block_id: block.id, type: block.type });
        }
        if (!stylesEqual(oldBlock.styles, block.styles)) {
            ops.push({
                op_type: "set_style",
                block_id: block.id,
                styles: Object.assign({}, block.styles),
            });
        }
        const components =
            oldBlock.content !== block.content
                ? diffTextComponents(oldBlock.content, block.content)
                : [];
        if (components.length) {
            ops.push(makeTextOp(block.id, components));
        }
        // Emit inline formatting changes (set_marks) after accounting for any
        // mark-range shift caused by the concurrent text edit above.
        const markOps = diffMarksForBlock(oldBlock, block, components);
        for (const markOp of markOps) {
            ops.push(markOp);
        }
    });

    return ops;
}

/**
 * A single co-editing client. Holds the live document (acked + pending) and a
 * pending queue of un-acked local ops. Incoming remote ops are transformed
 * against the pending queue before application, and the pending ops are
 * transformed in turn, so all clients converge on the same document once they
 * have applied the same set of ops.
 */
export function createOtClient(clientId, initialDoc) {
    // ``clientId`` is the OT identity. It is compared with strict equality
    // against ``client_id`` on wire ops (self-echo suppression) and serialized
    // as-is. A numeric snowflake would round past 2**53 and, once the gateway
    // stringifies ``client_id``, would no longer match its own echoed op — so
    // normalize once to the exact decimal string here.
    const state = {
        clientId: String(clientId),
        doc: cloneDoc({ blocks: normalizeBlocks((initialDoc && initialDoc.blocks) || []) }),
        clock: 0,
        pending: [], // local ops awaiting ack, each with a ``_base`` snapshot
        appliedSeq: 0,
    };

    function nextClock() {
        state.clock += 1;
        return state.clock;
    }

    function localOp(op) {
        const full = cloneOp(op);
        full.client_id = state.clientId;
        full.clock = nextClock();
        full._base = cloneDoc(state.doc);
        applyOp(state.doc, full);
        state.pending.push(full);
        return full;
    }

    function acknowledge(op) {
        // A pending op may have been split into several pieces (a set_marks
        // split by a remote text edit); all pieces share the original
        // clock/client_id, so remove every matching entry.
        state.pending = state.pending.filter(function (pending) {
            return !(pending.client_id === op.client_id && pending.clock === op.clock);
        });
    }

    function receiveRemote(op, seq) {
        if (!op || isNoop(op)) {
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: false, op: null };
        }
        // A full-document replace is authoritative (restore / reconcile): it
        // replaces the model and discards any un-acked local edits, which is
        // exactly the last-writer-wins behavior a restore expects.
        if (op.op_type === "replace_all") {
            state.doc = cloneDoc({ blocks: normalizeBlocks(op.blocks) });
            state.pending = [];
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: true, op };
        }
        if (op.client_id === state.clientId) {
            acknowledge(op);
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: false, op: null };
        }

        // Generalized transform of a (possibly splitting) remote op against
        // the pending queue. Both the remote and each pending op are kept as
        // lists because set_marks ops split when a concurrent text edit
        // inserts inside their range.
        let remoteList = [cloneOp(op)];
        const newPending = [];
        for (const pending of state.pending) {
            let pendingPieces = [cloneOp(pending)];
            const nextRemotes = [];
            for (const remote of remoteList) {
                const nextPieces = [];
                for (const piece of pendingPieces) {
                    const [rpList, ppList] = transform(remote, piece, piece._base);
                    for (const rp of rpList) nextRemotes.push(rp);
                    for (const pp of ppList) nextPieces.push(pp);
                }
                pendingPieces = nextPieces;
            }
            for (const piece of pendingPieces) {
                piece._base = cloneDoc(pending._base);
                for (const remote of remoteList) {
                    applyOp(piece._base, remote);
                }
                newPending.push(piece);
            }
            remoteList = nextRemotes;
        }
        for (const remote of remoteList) {
            applyOp(state.doc, remote);
        }
        state.pending = newPending;

        if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        return { applied: remoteList.length > 0, op: remoteList };
    }

    function replaceAll(blocks, seq) {
        state.doc = cloneDoc({ blocks: normalizeBlocks(blocks) });
        state.pending = [];
        if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        return state.doc;
    }

    return {
        get doc() {
            return state.doc;
        },
        get pending() {
            return state.pending;
        },
        get clock() {
            return state.clock;
        },
        get appliedSeq() {
            return state.appliedSeq;
        },
        setAppliedSeq(seq) {
            state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        },
        localOp,
        receiveRemote,
        acknowledge,
        replaceAll,
    };
}

export default {
    genId,
    makeBlock,
    normalizeBlock,
    normalizeBlocks,
    cloneDoc,
    blockIndex,
    findBlock,
    compareClock,
    applyOp,
    applyOps,
    transform,
    transformTextOps,
    applyTextComponents,
    diffTextComponents,
    diffBlocks,
    makeTextOp,
    createOtClient,
    normalizeMark,
    normalizeMarks,
    visibleMarks,
    applyMarks,
    transformBoundary,
    shiftMarksThroughText,
    diffMarksForBlock,
};
