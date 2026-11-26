/**
 * The release version check, and the tag assertion that makes a tag mean
 * something.
 *
 * scripts/check-release-version.mjs runs in the pre-commit hook (internal
 * consistency only) and in CI with --tag on tag pipelines. These tests run it
 * against throwaway fixtures so the failure modes are pinned: a stale page
 * cache buster, a stale shipped config, a tag that names a different version,
 * and a tag that is not a release tag at all.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'scripts/check-release-version.mjs');

/** A tree where every source names `version`. */
const tree = (version) => ({
    'package.json': JSON.stringify({ name: 'plexichat-client', version }),
    'package-lock.json': JSON.stringify({
        name: 'plexichat-client',
        version,
        packages: { '': { name: 'plexichat-client', version } },
    }),
    'public/config.js': `window.PLEXICHAT_CONFIG = {\n  serverUrl: "",\n  version: "${version}"\n};\n`,
    'src/js/api/core.js': `  state.clientVersion = window.PLEXICHAT_VERSION || "${version}";\n`,
    'src/app.html': `<script src="/config.js?v=${version}"></script>\n`,
    'src/index.html': `<script src="/config.js?v=${version}"></script>\n`,
});

function fixture(files) {
    const dir = mkdtempSync(join(tmpdir(), 'plexichat-version-'));
    for (const [relative, contents] of Object.entries(files)) {
        const target = join(dir, relative);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, contents);
    }
    return dir;
}

function check(files, args = []) {
    const dir = fixture(files);
    // A tag pipeline exports CI_COMMIT_TAG, which the script honours even with
    // --root; leaving it set made the consistent fixture look like a stale tag.
    const { CI_COMMIT_TAG: _tag, ...env } = process.env;
    try {
        return spawnSync(
            process.execPath,
            [SCRIPT, '--root', dir, ...args],
            { encoding: 'utf8', env },
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('a consistent tree passes, reporting every claim it checked', () => {
    const result = check(tree('1.0.0a141'));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1\.0\.0a141 agrees across \d+ claim/);
});

test('a page left on the previous version fails and names the page', () => {
    const files = tree('1.0.0a141');
    files['src/app.html'] = '<script src="/config.js?v=1.0.0a139"></script>\n';
    const result = check(files);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /app\.html/);
    assert.match(result.stderr, /1\.0\.0a139/);
});

test('a shipped config left on the previous version fails', () => {
    const files = tree('1.0.0a141');
    files['public/config.js'] = 'window.PLEXICHAT_CONFIG = {\n  version: "1.0.0a139"\n};\n';
    const result = check(files);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /public\/config\.js/);
});

test('the API client fallback and the lockfile are checked too', () => {
    const staleFallback = tree('1.0.0a141');
    staleFallback['src/js/api/core.js'] =
        '  state.clientVersion = window.PLEXICHAT_VERSION || "1.0.0a138";\n';
    assert.match(check(staleFallback).stderr, /api\/core\.js/);

    const staleLock = tree('1.0.0a141');
    staleLock['package-lock.json'] = JSON.stringify({ version: '1.0.0a139' });
    assert.match(check(staleLock).stderr, /package-lock\.json/);
});

test('a tag naming the tree version passes', () => {
    const result = check(tree('1.0.0a141'), ['--tag', '1.0.0a141']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /matches tag 1\.0\.0a141/);
});

test('a tag naming a different version fails', () => {
    const result = check(tree('1.0.0a141'), ['--tag', '1.0.0a139']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tag 1\.0\.0a139 does not match/);
});

test('a tag that is not a release tag fails', () => {
    const result = check(tree('1.0.0a141'), ['--tag', 'release-140']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /is not a release tag/);
});

test('CI_COMMIT_TAG is honoured without --tag', () => {
    const dir = fixture(tree('1.0.0a141'));
    try {
        const result = spawnSync(
            process.execPath,
            [SCRIPT, '--root', dir],
            { encoding: 'utf8', env: { ...process.env, CI_COMMIT_TAG: '1.0.0a139' } },
        );
        assert.equal(result.status, 1);
        assert.match(result.stderr, /does not match/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
