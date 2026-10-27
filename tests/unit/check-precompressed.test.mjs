/**
 * The guard that catches an uncompressed bundle.
 *
 * `gzip_static` silently serves the plain file when no `.gz` exists, so a
 * precompression regression is invisible in the browser and in the build log.
 * These cases pin what the guard accepts (a correct twin, files it is not
 * supposed to care about) and what it must reject (missing, stale, corrupt or
 * larger-than-original twins).
 *
 * Run with: node --test tests/unit/check-precompressed.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { checkDir } = require('../../scripts/check-precompressed.cjs');
const { precompressDir } = require('../../scripts/precompress.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, '..', '..', 'scripts', 'check-precompressed.cjs');

const BODY = `console.log(${JSON.stringify('x'.repeat(4096))});`;

function makeDist(withTwins = true) {
    const dir = mkdtempSync(join(tmpdir(), 'check-precompressed-'));
    writeFileSync(join(dir, 'app-abc.js'), BODY);
    writeFileSync(join(dir, 'index.html'), `<html>${'a'.repeat(4096)}</html>`);
    writeFileSync(join(dir, 'logo.png'), Buffer.alloc(4096, 9));
    if (withTwins) precompressDir(dir);
    return dir;
}

test('a correctly precompressed bundle passes', () => {
    const dir = makeDist();
    try {
        const { checked, problems } = checkDir(dir);

        assert.deepEqual(problems, []);
        // The png is not a compressible type and is not expected to have a twin.
        assert.equal(checked, 2);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a missing twin is reported by name', () => {
    const dir = makeDist();
    try {
        rmSync(join(dir, 'app-abc.js.gz'));
        const { problems } = checkDir(dir);

        assert.equal(problems.length, 1);
        assert.match(problems[0], /app-abc\.js: no \.gz twin/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a stale twin is reported instead of passing on the file name alone', () => {
    const dir = makeDist();
    try {
        // Rebuilt asset with an old twin: gzip_static would serve the old bytes.
        writeFileSync(join(dir, 'app-abc.js'), `${BODY}\n// changed`);
        const { problems } = checkDir(dir);

        assert.equal(problems.length, 1);
        assert.match(problems[0], /app-abc\.js: twin is stale/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a corrupt twin is rejected', () => {
    const dir = makeDist();
    try {
        writeFileSync(join(dir, 'app-abc.js.gz'), Buffer.from('not gzip at all'));
        const { problems } = checkDir(dir);

        assert.equal(problems.length, 1);
        assert.match(problems[0], /twin is not valid gzip/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a twin larger than its original is rejected', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-precompressed-'));
    try {
        // Incompressible content: gzip adds its header and trailer, so the
        // twin is bigger than the file it claims to replace.
        const raw = randomBytes(4096);
        writeFileSync(join(dir, 'noise.txt'), raw);
        writeFileSync(join(dir, 'noise.txt.gz'), gzipSync(raw));

        const { problems } = checkDir(dir);
        assert.equal(problems.length, 1);
        assert.match(problems[0], /twin is not smaller/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('files below the minimum size and uncompressible types are ignored', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-precompressed-'));
    try {
        writeFileSync(join(dir, 'tiny.json'), '{"ok":true}');
        writeFileSync(join(dir, 'vector.png'), Buffer.alloc(4096, 3));
        const { checked, problems } = checkDir(dir);

        assert.deepEqual(problems, []);
        assert.equal(checked, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the CLI exits 0 on a good bundle and 1 on a broken one', async () => {
    const good = makeDist();
    const broken = makeDist(false);
    try {
        const { stdout } = await execFileAsync(process.execPath, [SCRIPT, good]);
        assert.match(stdout, /2 asset\(s\) have a valid \.gz twin/);

        await assert.rejects(
            execFileAsync(process.execPath, [SCRIPT, broken]),
            (error) => error.code === 1 && /would be served uncompressed/.test(error.stderr),
        );
        assert.ok(readFileSync(join(good, 'app-abc.js.gz')));
    } finally {
        rmSync(good, { recursive: true, force: true });
        rmSync(broken, { recursive: true, force: true });
    }
});
