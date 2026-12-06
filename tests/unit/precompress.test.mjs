/**
 * Build-time gzip precompression of the client bundle.
 *
 * ``scripts/precompress.cjs`` is what makes the image's ``gzip_static on``
 * work: without a ``.gz`` next to an asset nginx serves the plain file, which
 * is exactly the uncompressed deployment this was added for. So these tests pin
 * what gets a ``.gz``, what deliberately does not, and that the bytes decompress
 * back to the original.
 *
 * Run with: node --test tests/unit/precompress.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { precompressDir, parseArgs } = require('../../scripts/precompress.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, '..', '..', 'scripts', 'precompress.cjs');

const JS_BODY = `console.log(${JSON.stringify('x'.repeat(4096))});`;

function makeDist() {
    const root = mkdtempSync(join(tmpdir(), 'precompress-'));
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'index.html'), `<html><body>${'a'.repeat(4096)}</body></html>`);
    writeFileSync(join(root, 'assets', 'index-abc123.js'), JS_BODY);
    writeFileSync(join(root, 'assets', 'index-abc123.js.map'), '{"mappings":"AAAA"}');
    writeFileSync(join(root, 'assets', 'logo-abc123.png'), Buffer.alloc(8192, 7));
    writeFileSync(join(root, 'assets', 'icon.svg'), `<svg>${'<rect/>'.repeat(600)}</svg>`);
    // Below the 1 KiB floor: gzip header + trailer would cost more than it saves.
    writeFileSync(join(root, 'tiny.json'), '{"ok":true}');
    return root;
}

test('every compressible, large-enough file gets a gz twin that round-trips', () => {
    const dist = makeDist();
    try {
        const report = precompressDir(dist);

        assert.deepEqual(
            [...report.compressed].sort(),
            ['assets/icon.svg', 'assets/index-abc123.js', 'index.html'],
        );
        for (const rel of report.compressed) {
            const raw = readFileSync(join(dist, rel));
            const gz = readFileSync(join(dist, `${rel}.gz`));
            assert.deepEqual(gunzipSync(gz), raw, `${rel} must decompress to the original`);
            assert.ok(gz.length < raw.length, `${rel} must actually be smaller`);
        }
        assert.ok(report.gzBytes < report.rawBytes);
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('sourcemaps, already-compressed assets and tiny files are left alone', () => {
    const dist = makeDist();
    try {
        precompressDir(dist);

        for (const rel of [
            'assets/index-abc123.js.map',
            'assets/logo-abc123.png',
            'tiny.json',
        ]) {
            assert.throws(
                () => readFileSync(join(dist, `${rel}.gz`)),
                /ENOENT/,
                `${rel} should not be precompressed`,
            );
        }
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('a compressed file is never larger than its original', () => {
    const dist = mkdtempSync(join(tmpdir(), 'precompress-'));
    try {
        // Random bytes do not compress; gzip output would be larger.
        writeFileSync(join(dist, 'noise.bin.txt'), Buffer.from(
            Array.from({ length: 4096 }, () => Math.floor(Math.random() * 256)),
        ));
        const report = precompressDir(dist, { extensions: new Set(['.txt']) });

        assert.equal(report.compressed.length, 0);
        assert.equal(report.skipped, 1);
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('--min-bytes and --level are validated', () => {
    assert.deepEqual(parseArgs(['dist']), { dir: 'dist', minBytes: 1024, level: 9 });
    assert.equal(parseArgs(['dist', '--min-bytes', '0']).minBytes, 0);
    assert.equal(parseArgs(['dist', '--level', '6']).level, 6);
    assert.throws(() => parseArgs(['dist', '--level', '12']), /between 1 and 9/);
    assert.throws(() => parseArgs(['dist', '--min-bytes', '-1']), /non-negative/);
    assert.throws(() => parseArgs([]), /directory/);
    assert.throws(() => parseArgs(['dist', '--bogus']), /unknown argument/);
});

test('the CLI writes gz files and succeeds', async () => {
    const dist = makeDist();
    try {
        const { stdout } = await execFileAsync(process.execPath, [SCRIPT, dist]);
        assert.match(stdout, /3 file\(s\) gzipped/);
        assert.deepEqual(
            gunzipSync(readFileSync(join(dist, 'assets', 'index-abc123.js.gz'))),
            readFileSync(join(dist, 'assets', 'index-abc123.js')),
        );
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('the CLI exits 2 when the directory does not exist', async () => {
    await assert.rejects(
        execFileAsync(process.execPath, [SCRIPT, '/nonexistent/dist-dir']),
        (error) => error.code === 2 && /no such directory/.test(error.stderr),
    );
});
