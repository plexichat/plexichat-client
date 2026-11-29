/**
 * The module size gate must keep rejecting new oversized files after the
 * reviewed baseline is introduced. Every fixture writes a fresh tree so the
 * checks never depend on the current checkout's contents.
 *
 * Run with: node --test tests/unit/large-files-baseline.test.mjs
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CHECKER = path.join(HERE, '..', '..', 'scripts', 'check-large-files.mjs');

/** @param {number} count */
function lines(count) {
    return Array.from({ length: count }, (_, index) => `// line ${index + 1}`).join('\n');
}

/** @param {import('node:test').TestContext} t */
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'size-baseline-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'src', 'js'), { recursive: true });
    writeBaseline(dir, {});
    return dir;
}

/** @param {string} dir @param {Record<string, {lines: number, status: string}>} files */
function writeBaseline(dir, files) {
    fs.writeFileSync(path.join(dir, 'baseline.json'), JSON.stringify({
        version: '1.0',
        threshold: 1000,
        description: 'Reviewed exceptions for the JS module size gate.',
        files,
    }));
}

/** @param {string} dir @param {string} file @param {number} count */
function writeModule(dir, file, count) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, lines(count));
}

/** @param {string} dir @param {string[]} extra */
function run(dir, extra = []) {
    const result = spawnSync(process.execPath, [
        CHECKER, '--root', dir, '--baseline', path.join(dir, 'baseline.json'), ...extra,
    ], { encoding: 'utf8', cwd: ROOT });
    assert.equal(result.error, undefined, String(result.error));
    return result;
}

test('the real tree passes with the reviewed baseline', () => {
    const result = spawnSync(process.execPath, [CHECKER], { encoding: 'utf8', cwd: ROOT });
    assert.equal(result.error, undefined, String(result.error));
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test('a baselined module at its recorded size is accepted', (t) => {
    const dir = fixture(t);
    writeModule(dir, 'src/js/known.js', 1005);
    writeBaseline(dir, {
        'src/js/known.js': { lines: 1005, status: 'pre-existing, tracked for splitting' },
    });

    const result = run(dir);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /baselined: pre-existing, tracked for splitting/);
});

test('a new oversized module is rejected even with a baseline present', (t) => {
    const dir = fixture(t);
    writeModule(dir, 'src/js/known.js', 1005);
    writeBaseline(dir, {
        'src/js/known.js': { lines: 1005, status: 'pre-existing, tracked for splitting' },
    });
    writeModule(dir, 'src/js/new-offender.js', 1001);

    const result = run(dir);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /src\/js\/new-offender\.js/);
    assert.match(result.stderr, /not in the baseline/);
});

test('growth past a recorded baseline count is rejected', (t) => {
    const dir = fixture(t);
    writeModule(dir, 'src/js/growing.js', 1006);
    writeBaseline(dir, {
        'src/js/growing.js': { lines: 1005, status: 'pre-existing, tracked for splitting' },
    });

    const result = run(dir);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /BASELINE EXCEEDED: recorded 1005/);
    assert.match(result.stderr, /grew to 1006 lines from the recorded 1005/);
});

test('an explicit --lines audit still sees baselined modules', (t) => {
    const dir = fixture(t);
    writeModule(dir, 'src/js/known.js', 600);
    writeBaseline(dir, {
        'src/js/known.js': { lines: 1005, status: 'pre-existing, tracked for splitting' },
    });

    const result = run(dir, ['--lines', '500']);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /src\/js\/known\.js/);
});
