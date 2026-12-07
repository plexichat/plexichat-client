// Diff engine: model -> granular ops.

import { diffTextComponents, makeTextOp } from './text.js';
import { cloneMarks, diffMarksForBlock, normalizeBlocks } from './model.js';
import { safeCloneObject } from './safe-copy.js';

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
                    styles: safeCloneObject(block.styles),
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
                styles: safeCloneObject(block.styles),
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
