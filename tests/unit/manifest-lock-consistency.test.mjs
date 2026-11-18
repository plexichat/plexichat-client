/**
 * Manifest <-> lockfile <-> release-version consistency on the real tree.
 *
 * `check-pinned-deps.mjs` and `check-release-version.mjs` guard these
 * invariants in pre-commit and CI, but their own regression tests exercise
 * throwaway fixtures. This suite pins the *checked-in* metadata directly, so a
 * bump that touches package.json but forgets the lock (or the shipped version
 * claims) fails `npm run test:unit` even without those gates in the loop.
 *
 * It deliberately makes no network calls and does not require node_modules:
 * everything asserted here is a property of the two committed JSON files (plus
 * one invocation of the version-claim checker against the working tree).
 *
 * Run with: node --test tests/unit/manifest-lock-consistency.test.mjs
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (relative) => JSON.parse(readFileSync(join(ROOT, relative), 'utf8'));

const pkg = readJson('package.json');
const lock = readJson('package-lock.json');
const lockRoot = lock.packages?.[''] ?? {};

/** PEP 440 style used by the release tags (see scripts/check-release-version.mjs). */
const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:[abrc]\d+)?$/;

/** Specs that cannot be pinned to a hashed tarball by the lockfile. */
const UNPINNED = /^(?:\*|x|X|latest|next|\*\.\*\.\*)$/;
const UNSAFE_PREFIX = /^(?:git(?:\+|\:\/\/)|github:|gitlab:|bitbucket:|file:|link:|workspace:|npm:|http:\/\/)/i;

const directDeps = () => ({
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
});

test('package.json declares a well-formed release version', () => {
    assert.match(
        pkg.version ?? '',
        RELEASE_VERSION,
        `package.json version ${JSON.stringify(pkg.version)} is not a release version`,
    );
});

test('package-lock.json agrees with package.json on name and version', () => {
    assert.equal(lock.name, pkg.name, 'lockfile name drifted from package.json');
    assert.equal(lockRoot.name, pkg.name, 'lockfile root name drifted from package.json');
    assert.equal(lock.version, pkg.version, 'lockfile version drifted from package.json');
    assert.equal(lockRoot.version, pkg.version, 'lockfile root version drifted from package.json');
});

test('the lockfile is v3 so npm ci can reproduce the tree', () => {
    assert.equal(lock.lockfileVersion, 3, `unexpected lockfileVersion ${lock.lockfileVersion}`);
});

test('the lock root records exactly the declared direct dependencies', () => {
    for (const field of ['dependencies', 'devDependencies']) {
        assert.deepEqual(
            lockRoot[field] ?? {},
            pkg[field] ?? {},
            `lockfile root ${field} drifted from package.json; regenerate package-lock.json`,
        );
    }
});

test('no direct dependency uses an unpinned or non-registry spec', () => {
    for (const [name, spec] of Object.entries(directDeps())) {
        assert.equal(typeof spec, 'string', `${name}: empty dependency spec`);
        assert.doesNotMatch(spec, UNPINNED, `${name}: open-ended spec '${spec}' cannot be pinned`);
        assert.doesNotMatch(spec, UNSAFE_PREFIX, `${name}: spec '${spec}' bypasses the registry tarball`);
    }
});

test('every direct dependency resolves to an integrity-pinned https tarball', () => {
    for (const name of Object.keys(directDeps())) {
        const entry = lock.packages?.[`node_modules/${name}`];
        assert.ok(entry, `${name}: no lockfile entry; regenerate package-lock.json`);
        assert.match(
            entry.resolved ?? '',
            /^https:\/\//,
            `${name}: lockfile resolves over a non-HTTPS URL`,
        );
        assert.match(
            entry.integrity ?? '',
            /^(?:sha512-|sha1-)[A-Za-z0-9+/=]+$/,
            `${name}: lockfile entry has no integrity digest; npm ci cannot verify it`,
        );
    }
});

test('every shipped version claim still agrees with package.json', () => {
    // End-to-end check on the real tree: package.json, package-lock.json,
    // public/config.js, the API fallback and every entry page's cache buster.
    const result = spawnSync(
        process.execPath,
        [join(ROOT, 'scripts/check-release-version.mjs')],
        { encoding: 'utf8', cwd: ROOT, env: { ...process.env, CI_COMMIT_TAG: '' } },
    );
    assert.equal(result.error, undefined, String(result.error));
    assert.equal(result.status, 0, result.stderr);
});
