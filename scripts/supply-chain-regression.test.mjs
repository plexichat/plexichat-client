/**
 * Supply-chain regression tests for the client gates.
 *
 * Every gate must pass on the real tree and fail on a synthetic tree that
 * reintroduces the weakness it guards: an unpinned dependency, a new token
 * without a baseline entry, a widened permission, or a missing checksum.
 * The test also asserts each gate is actually invoked by the pipeline, so a
 * check that is written but never run fails here.
 *
 * Run with: node --test scripts/supply-chain-regression.test.mjs
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SCRIPTS = {
    pinned: path.join(HERE, 'check-pinned-deps.mjs'),
    secrets: path.join(HERE, 'check-secrets-baseline.mjs'),
    permissions: path.join(HERE, 'check-ci-permissions.mjs'),
    checksums: path.join(HERE, 'check-artifact-checksums.mjs'),
};

/** @param {string} script @param {string[]} args */
function run(script, args = []) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: ROOT });
    assert.equal(result.error, undefined, String(result.error));
    return result;
}

/** @param {Record<string, string>} files */
function fixture(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supply-chain-'));
    for (const [name, content] of Object.entries(files)) {
        const target = path.join(dir, name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
    }
    return dir;
}

test('every gate passes on the real tree', () => {
    for (const [name, script] of Object.entries(SCRIPTS)) {
        const args = name === 'pinned' ? [] : ['--root', ROOT];
        const result = run(script, args);
        assert.equal(result.status, 0, `${name}: ${result.stderr}`);
    }
});

test('every gate is wired into the pipeline as a blocking job', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.gitlab-ci.yml'), 'utf8');
    for (const [name, script] of Object.entries(SCRIPTS)) {
        assert.ok(ci.includes(path.basename(script)), `${name} gate is not invoked by the pipeline`);
    }
    assert.ok(ci.includes('allow_failure: false'), 'supply-chain gates must be blocking');
});

test('an open-ended dependency spec is rejected', () => {
    const dir = fixture({
        'package.json': JSON.stringify({
            name: 'fixture',
            version: '1.0.0',
            dependencies: { evil: '*' },
        }),
        'package-lock.json': JSON.stringify({
            name: 'fixture',
            version: '1.0.0',
            lockfileVersion: 3,
            packages: { '': { name: 'fixture', version: '1.0.0', dependencies: { evil: '*' } } },
        }),
    });
    const result = run(SCRIPTS.pinned, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /open-ended spec/);
});

test('a locked tarball without an integrity digest is rejected', () => {
    const dir = fixture({
        'package.json': JSON.stringify({ name: 'fixture', version: '1.0.0', dependencies: { evil: '^1.0.0' } }),
        'package-lock.json': JSON.stringify({
            name: 'fixture',
            version: '1.0.0',
            packages: {
                '': { dependencies: { evil: '^1.0.0' } },
                'node_modules/evil': { resolved: 'https://registry.npmjs.org/evil' },
            },
        }),
    });
    const result = run(SCRIPTS.pinned, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no integrity digest/);
});

test('a new token without a baseline entry is rejected, then accepted when baselined', () => {
    const token = `AKIA${'A'.repeat(16)}`;
    const baselinePath = path.join(fixture({}), 'secret-baseline.json');
    fs.writeFileSync(baselinePath, JSON.stringify({ results: {} }));
    const dir = fixture({ 'token.js': `const key = "${token}";\n` });
    const result = run(SCRIPTS.secrets, ['--root', dir, '--baseline', baselinePath]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /new AWSKeyDetector token/);

    const digest = crypto.createHash('sha1').update(token, 'utf8').digest('hex');
    fs.writeFileSync(baselinePath, JSON.stringify({ results: { 'token.js': [{ hashed_secret: digest }] } }));
    const accepted = run(SCRIPTS.secrets, ['--root', dir, '--baseline', baselinePath]);
    assert.equal(accepted.status, 0, accepted.stderr);
});

test('a widened privileged variable is rejected', () => {
    const dir = fixture({
        '.gitlab-ci.yml': [
            'stages:',
            '  - test',
            'evil:',
            '  stage: test',
            '  script:',
            '    - echo "$PLEXICHAT_MR_PAT"',
            '',
        ].join('\n'),
    });
    const result = run(SCRIPTS.permissions, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /privileged variable PLEXICHAT_MR_PAT/);
});

test('an out-of-policy OIDC audience is rejected', () => {
    const dir = fixture({
        '.gitlab-ci.yml': [
            'stages:',
            '  - test',
            'create_merge_request:',
            '  stage: test',
            '  id_tokens:',
            '    TOKEN:',
            "      aud: https://elsewhere.example",
            '  script:',
            '    - true',
            '',
        ].join('\n'),
    });
    const result = run(SCRIPTS.permissions, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /outside the policy audience/);
});

test('an unlocked npm install is rejected', () => {
    const dir = fixture({
        '.gitlab-ci.yml': [
            'stages:',
            '  - test',
            'install:',
            '  stage: test',
            '  script:',
            '    - npm install evil-package',
            '',
        ].join('\n'),
    });
    const result = run(SCRIPTS.checksums, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /use 'npm ci'/);
});

test('an npm i shorthand install is rejected', () => {
    const dir = fixture({
        '.gitlab-ci.yml': [
            'stages:',
            '  - test',
            'install:',
            '  stage: test',
            '  script:',
            '    - npm i evil-package',
            '',
        ].join('\n'),
    });
    const result = run(SCRIPTS.checksums, ['--root', dir]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CI uses 'npm i evil-package'; use 'npm ci'/);
});

test('a checksum sidecar mismatch is rejected on direct verification', () => {
    const dir = fixture({
        'artifact.bin': 'good bytes',
        'artifact.bin.sha256': `${'0'.repeat(64)}  artifact.bin\n`,
    });
    const result = run(SCRIPTS.checksums, ['--verify', path.join(dir, 'artifact.bin')]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /sha256 mismatch/);
});
