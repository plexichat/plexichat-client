// Document model: blocks, stable ids, inline marks, and op application.

import { applyTextComponents, isNoopTextOp } from './text.js';
import { safeCloneObject, safeObjectAssign } from './safe-copy.js';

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
        styles: block.styles ? safeCloneObject(block.styles) : {},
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
                styles: safeCloneObject(block.styles),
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

export function cloneOp(op) {
    // safeObjectAssign keeps the whole op prototype-clean too: a remote op with
    // an own `__proto__` key must not reparent the clone.
    return safeObjectAssign(op, {
        styles: op.styles ? safeCloneObject(op.styles) : undefined,
        block: op.block
            ? {
                  id: op.block.id,
                  type: op.block.type,
                  content: op.block.content,
                  styles: safeCloneObject(op.block.styles),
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

export function cloneMarks(marks) {
    // ``marks`` is raw remote JSON here (cloneOp passes op.block.marks
    // straight through), so an own ``__proto__`` key would make the old
    // ``Object.assign({}, m)`` invoke the inherited setter and reparent the
    // clone. ``normalizeMark`` then reads ``mark.key`` / ``mark.value`` by
    // inherited lookup and adopts attacker-chosen formatting straight into
    // document state. safeCloneObject drops the dangerous keys and defines
    // each remaining key as an own data property, so normalization only ever
    // sees real own values (or drops the degenerate mark when ``key`` is
    // absent).
    return (marks || []).map(function (m) {
        return safeCloneObject(m);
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
        if (typeof c === "number" && c > 0) {
            if (pos < index + c) {
                return result + (pos - index);
            }
            result += c;
            index += c;
        } else if (typeof c === "string") {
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
        if (typeof c === "number" && c > 0) {
            const rs = Math.max(start, oldIndex);
            const re = Math.min(end, oldIndex + c);
            if (re > rs) {
                ranges.push([newIndex + (rs - oldIndex), newIndex + (re - oldIndex)]);
            }
            newIndex += c;
            oldIndex += c;
        } else if (typeof c === "string") {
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
            if (block) block.styles = safeObjectAssign(block.styles, op.styles || {});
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

export function clampIndex(index, max) {
    const parsed = Number(index);
    if (!Number.isFinite(parsed)) return 0;
    if (parsed < 0) return 0;
    if (parsed > max) return max;
    return parsed;
}
