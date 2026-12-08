// Regression: mobile.js is an ES module consumed by Vite. A missing comma
// between two object-literal methods is tolerated by Node's ambiguous .js
// parse but fails the ESM parse used by the bundler/browser, breaking the
// vite-build pre-commit hook. Scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const source = fs.readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');

test('committed source keeps the object-literal separator before setupSidebarCloseOnSelect', () => {
    assert.match(source, /this\.setMenuButtonState\(false\);[\s\S]*?\n {4}\},\n[\s\S]*?setupSidebarCloseOnSelect\(\) \{/);
    assert.equal(source.includes('setupSidebarCloseOnSelect'), true, 'handler is retained');
});

test('committed mobile.js parses as an ES module', () => {
    const temp = path.join(os.tmpdir(), `plexichat-mobile-esm-${process.pid}.mjs`);
    try {
        fs.writeFileSync(temp, source);
        const result = spawnSync(process.execPath, ['--check', temp], { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr || 'ESM parse failed');
    } finally {
        fs.rmSync(temp, { force: true });
    }
});
