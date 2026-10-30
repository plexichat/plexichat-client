/**
 * The built `config.js` must carry the version that was built.
 *
 * `public/config.js` is copied into `dist/` verbatim, so the artifact used to
 * ship whichever literal the template was last edited to: a.1.0-131 shipped a
 * bundle whose config said a.1.0-124, and the public deployment served exactly
 * that (as a stale `config.js.gz` twin) while the running image was 131. The
 * build now stamps the version from `package.json`, so the artifact cannot
 * disagree with the release it came from.
 *
 * These cases pin what the stamp changes (only the version field), what it
 * leaves alone, and when it does nothing at all.
 *
 * Run with: node --test tests/unit/config-version-stamp.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { packageVersion, stampConfigVersion } = require('../../scripts/stamp-config-version.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, '..', '..', 'scripts', 'stamp-config-version.cjs');

const CONFIG = `window.PLEXICHAT_CONFIG = {\n  serverUrl: "",\n  hideServerField: false,\n  defaultTheme: "ocean",\n  version: "a.1.0-124"\n};\n`;

function makeDist(configJs = CONFIG) {
    const dir = mkdtempSync(join(tmpdir(), 'stamp-config-'));
    if (configJs !== null) writeFileSync(join(dir, 'config.js'), configJs);
    writeFileSync(join(dir, 'index.html'), '<html></html>');
    return dir;
}

test('the version field is replaced and nothing else in the file changes', () => {
    const dir = makeDist();
    try {
        const report = stampConfigVersion(dir, 'a.1.0-132');

        assert.equal(report.changed, true);
        assert.equal(report.previous, 'a.1.0-124');
        assert.equal(
            readFileSync(join(dir, 'config.js'), 'utf8'),
            CONFIG.replace('a.1.0-124', 'a.1.0-132'),
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a version that is already correct is left untouched', () => {
    const dir = makeDist(CONFIG.replace('a.1.0-124', 'a.1.0-132'));
    try {
        const before = readFileSync(join(dir, 'config.js'), 'utf8');
        const report = stampConfigVersion(dir, 'a.1.0-132');

        assert.equal(report.changed, false);
        assert.match(report.reason, /already stamped/);
        assert.equal(readFileSync(join(dir, 'config.js'), 'utf8'), before);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a version-looking string elsewhere in the file is not the one replaced', () => {
    const dir = makeDist(
        `// Build a.1.0-124 -- historical, must survive\nwindow.PLEXICHAT_CONFIG = {\n  version: "a.1.0-124"\n};\n`,
    );
    try {
        stampConfigVersion(dir, 'a.1.0-132');
        const text = readFileSync(join(dir, 'config.js'), 'utf8');

        assert.match(text, /^\/\/ Build a\.1\.0-124 -- historical/m, 'the comment was rewritten');
        assert.match(text, /^ {2}version: "a\.1\.0-132"$/m, 'the field was not stamped');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a build with no config.js, or one with no version field, is not an error', () => {
    const noConfig = makeDist(null);
    const noField = makeDist('window.PLEXICHAT_CONFIG = {};\n');
    try {
        assert.equal(stampConfigVersion(noConfig, 'a.1.0-132').changed, false);
        assert.match(stampConfigVersion(noConfig, 'a.1.0-132').reason, /no config\.js/);

        const report = stampConfigVersion(noField, 'a.1.0-132');
        assert.equal(report.changed, false);
        assert.match(report.reason, /no version field/);
        assert.equal(readFileSync(join(noField, 'config.js'), 'utf8'), 'window.PLEXICHAT_CONFIG = {};\n');
    } finally {
        rmSync(noConfig, { recursive: true, force: true });
        rmSync(noField, { recursive: true, force: true });
    }
});

test('a malformed version is refused instead of written', () => {
    const dir = makeDist();
    try {
        for (const bad of ['1.0.0', 'a.1.0', 'v1.2.3-4', 'a.1.0-']) {
            assert.throws(() => stampConfigVersion(dir, bad), /not a release version/);
        }
        assert.equal(readFileSync(join(dir, 'config.js'), 'utf8'), CONFIG);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the CLI stamps with the package version by default', async () => {
    const dir = makeDist();
    try {
        const { stdout } = await execFileAsync(process.execPath, [SCRIPT, dir]);
        assert.match(stdout, new RegExp(`config\\.js a\\.1\\.0-124 -> ${packageVersion()}`));
        assert.match(readFileSync(join(dir, 'config.js'), 'utf8'), new RegExp(`version: "${packageVersion()}"`));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the CLI exits 2 on a missing directory or a bad version', async () => {
    await assert.rejects(
        execFileAsync(process.execPath, [SCRIPT, '/nonexistent/dist-dir']),
        (error) => error.code === 2 && /no such directory/.test(error.stderr),
    );
    const dir = makeDist();
    try {
        await assert.rejects(
            execFileAsync(process.execPath, [SCRIPT, dir, '--version', 'nope']),
            (error) => error.code === 2 && /not a release version/.test(error.stderr),
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
