import { test } from "node:test";
import assert from "node:assert/strict";
import {
    cellInReadOnlyRanges,
    isFullSheetProtection,
    isSheetProtected,
} from "../../src/js/suite/apps/plexisum/protection.js";

const readOnly = { row_start: 1, row_end: 3, column_start: 0, column_end: 2, permission: 'read_only' };

test("cellInReadOnlyRanges detects cells inside a read-only range", () => {
    assert.equal(cellInReadOnlyRanges(1, 0, [readOnly]), true);
    assert.equal(cellInReadOnlyRanges(2, 1, [readOnly]), true);
    // Exclusive end bounds.
    assert.equal(cellInReadOnlyRanges(3, 0, [readOnly]), false);
    assert.equal(cellInReadOnlyRanges(1, 2, [readOnly]), false);
    assert.equal(cellInReadOnlyRanges(0, 0, [readOnly]), false);
});

test("cellInReadOnlyRanges ignores editable ranges and empty input", () => {
    assert.equal(cellInReadOnlyRanges(1, 0, [{ ...readOnly, permission: 'editable' }]), false);
    assert.equal(cellInReadOnlyRanges(1, 0, []), false);
    assert.equal(cellInReadOnlyRanges(1, 0, null), false);
});

test("isFullSheetProtection detects a full-sheet range", () => {
    const full = { row_start: 0, row_end: 1000000, column_start: 0, column_end: 16384, permission: 'read_only' };
    assert.equal(isFullSheetProtection(full, 1000000, 16384), true);
    assert.equal(isFullSheetProtection({ ...full, permission: 'editable' }, 1000000, 16384), false);
    assert.equal(isFullSheetProtection({ ...full, row_end: 999999 }, 1000000, 16384), false);
});

test("isSheetProtected reports when a full-sheet range exists", () => {
    const full = { row_start: 0, row_end: 1000000, column_start: 0, column_end: 16384, permission: 'read_only' };
    assert.equal(isSheetProtected([readOnly, full], 1000000, 16384), true);
    assert.equal(isSheetProtected([readOnly], 1000000, 16384), false);
    assert.equal(isSheetProtected([], 1000000, 16384), false);
});
