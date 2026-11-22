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
 * The implementation is split by concern: ``text.js`` (component lists),
 * ``model.js`` (blocks, marks, op application), ``structural.js`` (transform),
 * ``diff.js`` (model diffing) and ``client.js`` (the pending-queue client).
 *
 * This package is DOM-free so it runs under ``node --test`` as well as in the
 * browser.
 */

export {
    applyTextComponents,
    diffTextComponents,
    isDelete,
    isInsert,
    isNoopTextOp,
    isRetain,
    makeTextOp,
    textBaseLength,
    transformTextOps,
} from './text.js';
export {
    applyMarks,
    applyOp,
    applyOps,
    blockIndex,
    clampIndex,
    cloneDoc,
    cloneMarks,
    cloneOp,
    compareClock,
    diffMarksForBlock,
    findBlock,
    genId,
    isNoop,
    makeBlock,
    normalizeBlock,
    normalizeBlocks,
    normalizeMark,
    normalizeMarks,
    shiftMarkRange,
    shiftMarksThroughText,
    transformBoundary,
    visibleMarks,
} from './model.js';
export { transform } from './structural.js';
export { diffBlocks } from './diff.js';
export { createOtClient } from './client.js';

import {
    applyMarks,
    applyOp,
    applyOps,
    blockIndex,
    cloneDoc,
    compareClock,
    diffMarksForBlock,
    findBlock,
    genId,
    makeBlock,
    normalizeBlock,
    normalizeBlocks,
    normalizeMark,
    normalizeMarks,
    shiftMarksThroughText,
    transformBoundary,
    visibleMarks,
} from './model.js';
import { applyTextComponents, diffTextComponents, makeTextOp, transformTextOps } from './text.js';
import { transform } from './structural.js';
import { diffBlocks } from './diff.js';
import { createOtClient } from './client.js';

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
