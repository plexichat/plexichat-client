import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const attachments = read('../../src/js/app/attachments.js');
const composer = read('../../src/js/app/listeners-composer.js');
const shell = read('../../src/js/app/listeners-shell.js');

test('a shared guard bounds both queue length and total bytes', () => {
    assert.match(attachments, /MAX_PENDING_ATTACHMENTS = 20/);
    assert.match(attachments, /MAX_PENDING_TOTAL_BYTES = 100 \* 1024 \* 1024/);
    assert.match(attachments, /export function queueAttachmentError\(file\)/);
    assert.match(attachments, /queue\.length >= MAX_PENDING_ATTACHMENTS/);
    assert.match(attachments, /total > MAX_PENDING_TOTAL_BYTES/);
});

test('paste and file-pick both route through the guard', () => {
    assert.match(composer, /queueAttachmentError\(file\)/);
    assert.doesNotMatch(composer, /const maxSize = \(AppState\.maxFileSizeMB \|\| 10\)/);
    assert.match(shell, /queueAttachmentError\(file\)/);
    assert.doesNotMatch(shell, /const maxSize = \(AppState\.maxFileSizeMB \|\| 10\)/);
});
