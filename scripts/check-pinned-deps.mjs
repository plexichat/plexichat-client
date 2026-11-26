#!/usr/bin/env node
/**
 * Fail when a client dependency can enter the tree without a content hash.
 *
 * `npm ci` is only reproducible because package-lock.json records an integrity
 * digest for every resolved tarball.  This gate makes that an enforced
 * invariant instead of a convention:
 *
 *   * every direct dependency in package.json has a matching lock entry;
 *   * every locked tarball has an integrity digest and an https URL;
 *   * no dependency uses an open-ended spec (`*`, `latest`, `x`, a git/ref or
 *     a local path) that the lock cannot pin to a hashed artifact; and
 *   * the lock's root manifest agrees with package.json, so adding a
 *     dependency without regenerating the lock fails the pipeline.
 *
 * Node stdlib only — it runs in the same alpine image as the other lint gates,
 * before any dependency is installed.
 *
 * Run with: node scripts/check-pinned-deps.mjs [--root /path/to/repo]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');

/** Specs that cannot be pinned to a hashed tarball by the lockfile. */
const UNPINNED = /^(?:\*|x|X|latest|next|\*\.\*\.\*)$/;
const UNSAFE_PREFIX = /^(?:git(?:\+|\:\/\/)|github:|gitlab:|bitbucket:|file:|link:|workspace:|npm:|http:\/\/)/i;

/**
 * Resolve the repository root and read both manifests.
 * @param {string[]} argv
 */
function load(argv) {
    let root = DEFAULT_ROOT;
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--root' && argv[i + 1]) {
            root = path.resolve(argv[i + 1]);
            i += 1;
        }
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    return { root, pkg, lock };
}

/**
 * @param {Record<string, string>} deps
 * @param {string} label
 * @param {string[]} errors
 */
function checkSpecs(deps, label, errors) {
    for (const [name, spec] of Object.entries(deps ?? {})) {
        if (typeof spec !== 'string' || spec.trim() === '') {
            errors.push(`${label}.${name}: empty dependency spec`);
        } else if (UNPINNED.test(spec.trim())) {
            errors.push(`${label}.${name}: open-ended spec '${spec}' cannot be pinned to a hash`);
        } else if (UNSAFE_PREFIX.test(spec.trim())) {
            errors.push(`${label}.${name}: spec '${spec}' bypasses the integrity-locked registry tarball`);
        }
    }
}

/**
 * @param {ReturnType<typeof load>} input
 * @param {string[]} errors
 */
function checkLock(input, errors) {
    const { lock, pkg } = input;
    const packages = lock.packages ?? {};
    for (const [location, entry] of Object.entries(packages)) {
        if (!location) continue; // root manifest, checked separately
        if (entry.link) continue; // workspace links carry no tarball
        if (!entry.resolved) {
            errors.push(`package-lock.json: ${location} has no resolved URL`);
            continue;
        }
        if (!/^https:\/\//.test(entry.resolved)) {
            errors.push(`package-lock.json: ${location} resolves over a non-HTTPS URL '${entry.resolved}'`);
        }
        if (typeof entry.integrity !== 'string' || !/^(?:sha512-|sha1-)[A-Za-z0-9+/=]+$/.test(entry.integrity)) {
            errors.push(`package-lock.json: ${location} has no integrity digest; npm ci cannot verify it`);
        }
    }

    const rootEntry = packages[''] ?? {};
    for (const field of ['dependencies', 'devDependencies']) {
        const expected = pkg[field] ?? {};
        const recorded = rootEntry[field] ?? {};
        for (const name of Object.keys(expected)) {
            if (!(name in recorded)) {
                errors.push(`package-lock.json: ${field}.${name} is declared in package.json but not in the lock; run 'npm install --package-lock-only'`);
            }
        }
        for (const name of Object.keys(recorded)) {
            if (!(name in expected)) {
                errors.push(`package-lock.json: ${field}.${name} is locked but no longer declared in package.json; regenerate the lock`);
            }
        }
    }

    if (lock.name && pkg.name && lock.name !== pkg.name) {
        errors.push(`package-lock.json: name '${lock.name}' does not match package.json '${pkg.name}'`);
    }
    if (lock.version && pkg.version && lock.version !== pkg.version) {
        errors.push(`package-lock.json: version '${lock.version}' does not match package.json '${pkg.version}'`);
    }
}

function main() {
    const argv = process.argv.slice(2);
    const input = load(argv);
    const errors = [];
    checkSpecs(input.pkg.dependencies, 'dependencies', errors);
    checkSpecs(input.pkg.devDependencies, 'devDependencies', errors);
    checkLock(input, errors);
    if (errors.length > 0) {
        console.error('FAIL: client dependency pinning invariant violated');
        for (const error of errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    const count = Object.values(input.lock.packages ?? {}).filter((entry) => entry.integrity).length;
    console.log(`client dependency pinning OK: ${count} integrity-pinned tarballs`);
}

main();
