/**
 * The pipeline must verify scripts/ against digests pinned in the CI file.
 *
 * Every job now runs ``.script_guard`` before it touches anything in
 * ``scripts/``: the guard pipes the ``SCRIPT_CHECKSUMS`` variable through
 * ``sha256sum -c``, so a script that was edited -- or swapped -- in the
 * checkout fails the job before it executes. This test is the other half of
 * that pair: it recomputes the digests from the working tree and compares them
 * with the pins, so a change to a script that nobody re-pinned fails here
 * (test:unit) as well, with the exact command that fixes it.
 *
 * The CI file is read as text rather than parsed, so this needs no YAML
 * dependency.
 *
 * Run with: node --test tests/unit/ci-script-checksums.test.mjs
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CI = fs.readFileSync(path.join(ROOT, '.gitlab-ci.yml'), 'utf8');
const REPIN = 'find scripts -type f | sort | xargs sha256sum';

/**
 * The ``SCRIPT_CHECKSUMS`` block, parsed into ``path -> sha256``.
 * @returns {Map<string, string>}
 */
function pinnedChecksums() {
    const lines = CI.split('\n');
    const start = lines.findIndex((line) => /^\s+SCRIPT_CHECKSUMS:\s*\|/.test(line));
    assert.notEqual(
        start,
        -1,
        'SCRIPT_CHECKSUMS is missing from the CI file\'s variables',
    );

    const indent = /^(\s*)/.exec(lines[start + 1])?.[1]?.length ?? 0;
    const pins = new Map();
    for (const line of lines.slice(start + 1)) {
        if (line.trim() === '') continue;
        const leading = /^(\s*)/.exec(line)[1].length;
        if (leading < indent) break;
        const [hash, file] = line.trim().split(/\s+/);
        if (!hash || !file) continue;
        pins.set(file.replace(/^\*/, ''), hash);
    }
    return pins;
}

/** Every file under ``scripts/``, relative to the repo root. */
function scriptFiles(dir = 'scripts') {
    return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
        const rel = path.posix.join(dir, entry.name);
        return entry.isDirectory() ? scriptFiles(rel) : [rel];
    });
}

/** The lines of one top-level key, without its header. */
function blockLines(key) {
    const lines = CI.split('\n');
    const start = lines.findIndex((line) => line === `${key}:`);
    assert.notEqual(start, -1, `${key} is not a top-level key in .gitlab-ci.yml`);
    const body = [];
    for (const line of lines.slice(start + 1)) {
        if (line.trim() !== '' && !/^\s/.test(line)) break;
        body.push(line);
    }
    return body;
}

/** The sha256 of a file's bytes, as ``sha256sum`` prints it. */
function digest(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
}

test('every file in scripts/ is pinned', () => {
    const pins = pinnedChecksums();
    for (const file of scriptFiles()) {
        assert.ok(pins.has(file), `${file} runs in CI but is not pinned in SCRIPT_CHECKSUMS`);
    }
});

test('the pins match the working tree', () => {
    for (const [file, hash] of pinnedChecksums()) {
        assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} is pinned but does not exist`);
        assert.equal(
            digest(file),
            hash,
            `${file} changed without re-pinning SCRIPT_CHECKSUMS.\n`
                + 'Review the diff, then:\n'
                + `  ${REPIN}\n`
                + 'and paste the result into the SCRIPT_CHECKSUMS variable.',
        );
    }
});

test('the guard verifies the pins with sha256sum', () => {
    const guard = blockLines('.script_guard').join('\n');
    assert.match(guard, /SCRIPT_CHECKSUMS/, 'the guard must read the pins from the CI file');
    assert.match(guard, /sha256sum -c/, 'the guard must check the digests, not just print them');
    assert.match(guard, /exit 1/, 'a mismatch must fail the job rather than warn');
    // The pins arrive as a YAML block scalar, so the value carries a trailing
    // newline; BusyBox's sha256sum counts that blank line as a failed checksum
    // (pipeline #2500: "1 of 15" for fourteen good pins), so the guard filters
    // to well-formed entries before handing them over.
    assert.ok(
        guard.includes("grep -E '^[0-9a-f]+  [^ ]'"),
        'the guard must filter SCRIPT_CHECKSUMS to well-formed pins before sha256sum sees them',
    );
    assert.match(
        guard,
        /find scripts -type f \| wc -l/,
        'a pin for a file that is gone (or a missing pin) must fail the count, not slip past',
    );
});

test('every job that runs a script verifies the pins first', () => {
    const pins = pinnedChecksums();
    const lines = CI.split('\n');
    const reserved = new Set(['stages', 'variables', 'cache', 'default', 'include', 'workflow']);
    const jobs = lines
        .map((line) => line)
        .filter((line) => /^[A-Za-z0-9_.:-]+:$/.test(line))
        .map((line) => line.slice(0, -1))
        // Top-level keywords and hidden anchors that hold no job of their own.
        .filter((name) => !reserved.has(name) && !name.startsWith('.'));

    const guardRef = '!reference [.script_guard, script]';
    for (const name of jobs) {
        const body = blockLines(name).join('\n');
        // Which pinned scripts the job names at all.
        const named = [...pins.keys()].filter((file) => body.includes(file));
        if (named.length === 0) continue;
        // A job's own before_script replaces the one it inherits, so the guard
        // only arrives from the base when the job does not define its own.
        const base = /^\s+extends:\s*\.([A-Za-z0-9_-]+)/m.exec(body)?.[1];
        const inherited = base
            && !/^\s+before_script:/m.test(body)
            && blockLines(`.${base}`).join('\n').includes(guardRef);
        assert.ok(
            body.includes(guardRef) || inherited,
            `${name} runs ${named.join(', ')} without verifying SCRIPT_CHECKSUMS first:\n`
                + '  add `- !reference [.script_guard, script]` as the first before_script step',
        );
    }
});
