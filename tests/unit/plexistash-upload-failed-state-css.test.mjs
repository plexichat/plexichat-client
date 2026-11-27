/**
 * PlexiStash failed-upload state — scalar CSS/JS-text assertions only.
 *
 * addQueueRow() (upload.js) and createUploadTaskRow() (upload-queue.js) both
 * render a terminal upload failure: the former swaps in a warning icon plus
 * the `is-error` row class; the latter sets `data-status="failed"` with the
 * same `is-error` class. In both, the failure copy lives in
 * `.plexistash-upload-state`, which had no failing-state rule -- only
 * `[data-status="canceled"]` got its own treatment -- so a failed transfer
 * read with the same neutral ink as "Done"/"Uploading…".
 * plexistash.css now gives the failed state themed error ink and a bolder
 * weight as a non-colour cue. Scalar assertions only; no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const upload = read('../../src/js/suite/apps/plexistash/upload.js');
const queue = read('../../src/js/suite/apps/plexistash/upload-queue.js');
const variables = read('../../src/css/base/variables.css');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** First declaration block whose rule contains `selectorFragment`. */
function ruleFor(selectorFragment) {
    const idx = plain.indexOf(selectorFragment);
    assert.notEqual(idx, -1, `missing selector: ${selectorFragment}`);
    const open = plain.indexOf('{', idx);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selectorFragment}`);
    return plain.slice(open + 1, close);
}

test('both live row renderers mark a failed upload (non-vacuity)', () => {
    assert.match(upload, /row\.className = 'plexistash-upload-row is-working'/);
    assert.match(upload, /row\.classList\.add\('is-error'\)/);
    assert.match(upload, /icon\.className = 'ph ph-warning-circle'/);
    assert.match(queue, /row\.dataset\.status = t\.status/);
    assert.match(queue, /row\.classList\.toggle\('is-error',\s*t\.status === UPLOAD_STATUS\.failed\)/);
});

test('only the canceled state had its own treatment; failure now has one too', () => {
    const canceled = ruleFor('.plexistash-upload-row[data-status="canceled"] .plexistash-upload-state');
    assert.match(canceled, /text-decoration:\s*line-through\s*;/);
    assert.doesNotThrow(() => ruleFor('.plexistash-upload-row.is-error .plexistash-upload-state'));
    assert.doesNotThrow(() => ruleFor('.plexistash-upload-row[data-status="failed"] .plexistash-upload-state'));
});

test('the failed state gets themed error ink and a non-colour weight cue', () => {
    const failed = ruleFor('.plexistash-upload-row.is-error .plexistash-upload-state');
    assert.match(failed, /color:\s*var\(--error\)\s*;/, 'themed error ink');
    assert.match(failed, /font-weight:\s*600\s*;/, 'bolder weight survives forced-colors');
});

test('the fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(ruleFor('.plexistash-upload-row.is-error .plexistash-upload-state'), noHex);
});

test('the error token exists and the shared row layout is untouched', () => {
    assert.match(variables, /--error:/);
    const row = ruleFor('.plexistash-upload-row {');
    assert.match(row, /display:\s*grid\s*;/);
    assert.match(row, /gap:\s*6px\s*;/);
    assert.match(row, /grid-template-columns:\s*18px\s+1fr\s+auto\s+auto\s*;/);
});
