// Regression: buildFontPicker() in the PlexiScribe toolbar carried an unquoted
// `aria-label:` object key. A hyphen is not valid in a JS identifier, so the
// module was a genuine SyntaxError under a true ESM parse even though some
// transpilers accept it. Pin the quoted key plus a real `node --check` on a
// .mjs copy. Scalar/attribute assertions only: no imports, no DOM, no diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SRC = fs.readFileSync(
    new URL('../../src/js/plexiscribe/toolbar/dom.js', import.meta.url),
    'utf8',
);

test('font picker aria-label is a quoted, valid object key', () => {
    assert.match(SRC, /"aria-label":\s*"Font"/,
        'hyphenated key must be quoted to be valid JavaScript');
    assert.doesNotMatch(SRC, /^\s*aria-label\s*:/m,
        'unquoted aria-label object key is a SyntaxError');
});

test('buildFontPicker keeps the Font accessible name', () => {
    const fn = SRC.match(/export function buildFontPicker\(\)\s*\{[\s\S]*?\n\}/);
    assert.ok(fn, 'buildFontPicker is present');
    assert.match(fn[0], /"aria-label":\s*"Font"/,
        'the font select still exposes the "Font" accessible name');
});

test('module parses cleanly as ESM (node --check on a .mjs copy)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plexiscribe-dom-'));
    const file = path.join(dir, 'dom.mjs');
    fs.writeFileSync(file, SRC);
    try {
        const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
        assert.equal(r.status, 0, `node --check must pass: ${r.stderr}`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
