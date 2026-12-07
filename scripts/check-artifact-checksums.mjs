#!/usr/bin/env node
/**
 * Verify downloaded artifacts and dependencies before they are used.
 *
 * Two modes:
 *
 *   node scripts/check-artifact-checksums.mjs --verify dist.zip
 *       Check dist.zip against the sha256 sidecar produced by build:vite.
 *       The release job runs this before it publishes the artifact.
 *
 *   node scripts/check-artifact-checksums.mjs
 *       Pipeline gate: project installs must use `npm ci` (which verifies
 *       every integrity digest in the lock), the build job must emit a sha256
 *       sidecar for the bundle it zips, and the release job must verify that
 *       sidecar before publishing. Local sidecars must match their bytes.
 *
 * Node stdlib only. Run with --root /path/to/repo to check another checkout.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');

/** @param {string[]} argv */
function option(argv, name) {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
}

/** @param {string} artifact */
function verifySidecar(artifact) {
    const sidecar = `${artifact}.sha256`;
    if (!fs.existsSync(artifact)) throw new Error(`artifact ${artifact} is missing`);
    if (!fs.existsSync(sidecar)) throw new Error(`${sidecar} is missing; the artifact was never checksummed`);
    const expected = fs.readFileSync(sidecar, 'utf8').trim().split(/\s+/)[0];
    if (!/^[0-9a-f]{64}$/i.test(expected)) throw new Error(`${sidecar} does not hold a sha256 digest`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(artifact)).digest('hex');
    if (actual !== expected.toLowerCase()) {
        throw new Error(`${artifact} sha256 mismatch: expected ${expected}, got ${actual}`);
    }
    return `${path.basename(artifact)} verified (${actual.slice(0, 12)}...)`;
}

/** @param {string} text */
function jobBlock(text, name) {
    const lines = text.split('\n');
    const start = lines.findIndex((line) => line === `${name}:`);
    if (start < 0) return '';
    const body = [];
    for (const line of lines.slice(start + 1)) {
        if (line.trim() && !/^\s/.test(line)) break;
        body.push(line);
    }
    return body.join('\n');
}

function gate(root) {
    const errors = [];
    const ci = fs.readFileSync(path.join(root, '.gitlab-ci.yml'), 'utf8');

    // A plain `npm install` re-resolves ranges and can rewrite the lock. Its
    // `npm i` and `npm add` aliases do the same, so they are rejected too --
    // accepting the long form while allowing the shorthand would leave the
    // exact risk this gate exists to close one flag away.
    // Global tool installs (npm install -g ...) are the exception; those are
    // separate tools, not the project's dependency tree.
    for (const line of ci.split('\n')) {
        const command = line.trim().replace(/^-\s*/, '');
        if (/^npm\s+(?:install|i|add)\b/.test(command) && !/\s-g\b|--global\b/.test(command)) {
            errors.push(`CI uses '${command}'; use 'npm ci' so lockfile integrity digests are verified`);
        }
    }

    const build = jobBlock(ci, 'build:vite');
    if (!/sha256sum\s+dist\.zip\s*\|?\s*awk|sha256sum\s+dist\.zip\s*>/.test(build)) {
        errors.push('build:vite does not emit dist.zip.sha256; the release cannot verify what it publishes');
    }
    if (!/dist\.zip\.sha256/.test(build)) {
        errors.push('build:vite does not ship dist.zip.sha256 as an artifact');
    }

    const release = jobBlock(ci, 'release:create_release');
    if (!/check-artifact-checksums\.mjs\s+--verify\s+dist\.zip/.test(release)) {
        errors.push('release:create_release publishes dist.zip without verifying its checksum sidecar');
    }

    // Any sidecar already in the tree must match its bytes.
    /** @param {string} dir */
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (['.git', 'node_modules', '.npm', 'dist', 'test-results'].includes(entry.name)) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.sha256')) {
                const artifact = full.slice(0, -'.sha256'.length);
                if (fs.existsSync(artifact)) {
                    try {
                        verifySidecar(artifact);
                    } catch (error) {
                        errors.push(`checksum sidecar ${path.relative(root, full)}: ${error.message}`);
                    }
                }
            }
        }
    };
    walk(root);

    if (errors.length > 0) {
        console.error('FAIL: an artifact or dependency has no checksum pin');
        for (const error of errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    console.log('artifact checksums OK: npm ci integrity, build sidecar and release verification present');
}

function main() {
    const argv = process.argv.slice(2);
    if (argv.includes('--verify')) {
        const artifact = option(argv, '--verify');
        if (!artifact) {
            console.error('--verify needs an artifact path');
            process.exitCode = 2;
            return;
        }
        try {
            console.log(verifySidecar(path.resolve(artifact)));
        } catch (error) {
            console.error(`FAIL: ${error.message}`);
            process.exitCode = 1;
        }
        return;
    }
    const root = argv.includes('--root') ? path.resolve(option(argv, '--root')) : DEFAULT_ROOT;
    gate(root);
}

main();
