import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const shell = fs.readFileSync(
    new URL('../../src/js/app/listeners-shell.js', import.meta.url), 'utf8');
const attachments = fs.readFileSync(
    new URL('../../src/js/app/attachments.js', import.meta.url), 'utf8');

test('sticker embeds only carry web URLs', () => {
    assert.match(shell, /window\.sanitizeUrl\(sticker && sticker\.url, \['http:', 'https:'\]\)/);
    assert.match(shell, /if \(!safeStickerUrl\)/);
    assert.doesNotMatch(shell, /url: sticker\.url,/);
});

test('the attachment queue guard is shared by both entry points', () => {
    assert.match(attachments, /export function queueAttachmentError\(file\)/);
    assert.match(shell, /queueAttachmentError\(file\)/);
});
