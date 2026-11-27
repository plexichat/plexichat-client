/**
 * Regression: PlexiSum's sharing panels surfaced validation feedback (two
 * toast-only messages and one inline aria-live message) without flagging the
 * offending control, linking the visible message via aria-describedby, or
 * moving focus there. All three now go through the shared form-field-errors
 * helper (aria-invalid + aria-describedby + role=alert + focus, cleared on the
 * first correction). Scalar/source assertions only: no happy-dom deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC_URL = new URL('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js', import.meta.url);
const SRC = readFileSync(SRC_URL, 'utf8');

function section(startMarker, endMarker) {
    const start = SRC.indexOf(startMarker);
    assert.ok(start >= 0, `missing section start: ${startMarker}`);
    const end = SRC.indexOf(endMarker, start + 1);
    assert.ok(end >= 0, `missing section end: ${endMarker}`);
    return SRC.slice(start, end);
}

const grantForm = section('function renderGrantList(body)', 'async function loadGrants()');
const rangeForm = section('function renderRangeList(body)', 'function parseRangeBounds(text)');
const linkForm = section("const linkForm = document.createElement('div');", "const done = document.createElement('button');");

test('sharing panels import the shared field-error helper', () => {
    assert.ok(SRC.includes("import { flagFieldError, clearFieldError } from '../../../../app/form-field-errors.js';"));
});

test('share-workbook user ID error is flagged, linked, announced and focuses the field', () => {
    assert.ok(grantForm.includes("userId.id = 'plexisum-grant-user-id';"));
    assert.ok(grantForm.includes("userIdError.id = 'plexisum-grant-user-id-error';"));
    assert.ok(grantForm.includes("userIdError.setAttribute('role', 'alert');"));
    assert.ok(grantForm.includes('form.append(userId, perms, share, userIdError);'));
    assert.ok(grantForm.includes("flagFieldError(userId.id, userIdError.id, 'Enter a valid user ID');"));
    assert.ok(grantForm.includes('clearFieldError(userId.id, userIdError.id);'));
    assert.ok(grantForm.includes("window.showToast('Enter a valid user ID', 'warning');"), 'toast kept for parity');
});

test('range-permission error is flagged, linked, announced and clears on success', () => {
    assert.ok(rangeForm.includes("range.id = 'plexisum-range-permission-input';"));
    assert.ok(rangeForm.includes("rangeError.id = 'plexisum-range-permission-error';"));
    assert.ok(rangeForm.includes("rangeError.setAttribute('role', 'alert');"));
    assert.ok(rangeForm.includes('form.append(range, perm, apply, rangeError);'));
    assert.ok(rangeForm.includes("flagFieldError(range.id, rangeError.id, 'Enter a valid range like A1:C10');"));
    assert.ok(rangeForm.includes('clearFieldError(range.id, rangeError.id);'));
    assert.ok(rangeForm.includes("window.showToast('Enter a valid range like A1:C10', 'warning');"), 'toast kept for parity');
});

test('share-link expiry error is linked to the expiry field instead of floating inline', () => {
    assert.ok(linkForm.includes("expiry.id = 'plexisum-share-expiry-days';"));
    assert.ok(linkForm.includes("expiryError.id = 'plexisum-share-expiry-error';"));
    assert.ok(linkForm.includes("clearFieldError(expiry.id, expiryError.id);"));
    assert.ok(linkForm.includes('flagFieldError(expiry.id, expiryError.id, validation.error);'));
    assert.equal(linkForm.includes('expiryError.textContent = validation.error;'), false,
        'bare inline assignment without field linking must be gone');
});
