#!/usr/bin/env node
/**
 * Fail on a new token that has no entry in the client secret baseline.
 *
 * The backend keeps reviewed findings in .secrets.baseline; the client keeps
 * the equivalent in scripts/secret-baseline.json so the whole gate lives in
 * owned paths. Recognised token shapes are hashed with SHA1 exactly as
 * detect-secrets hashes a finding, and any hash absent from the baseline is a
 * failure that must be reviewed before it can be added.
 *
 * Node stdlib only: the gate runs before `npm ci` installs anything.
 *
 * Run with: node scripts/check-secrets-baseline.mjs [--root /path/to/repo]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');
const BASELINE = path.join(HERE, 'secret-baseline.json');

const PATTERNS = [
    ['AWSKeyDetector', /\b(?:AKIA|ASIA|AIDA|AROA|AIPA|ANPA|ANVA|AGPA)[A-Z0-9]{16}\b/g],
    ['GitHubTokenDetector', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
    ['GitLabTokenDetector', /\bglpat-[A-Za-z0-9_-]{20,}\b/g],
    ['SlackDetector', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
    ['StripeDetector', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g],
    ['OpenAIDetector', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g],
    ['JwtTokenDetector', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
    ['PrivateKeyDetector', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g],
];

const SKIP_DIRS = new Set([
    '.git',
    '.venv',
    'node_modules',
    '__pycache__',
    '.cache',
    '.npm',
    'dist',
    'test-results',
    'tests',
    'docs',
]);
const SKIP_SUFFIX = /\.(?:lock|pyc|png|jpe?g|gif|ico|woff2?|pdf|zip|gz|map)$/i;
const SKIP_FILES = new Set(['package-lock.json', 'secret-baseline.json']);

/** @param {string[]} argv */
function rootFrom(argv) {
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--root' && argv[i + 1]) return path.resolve(argv[i + 1]);
    }
    return DEFAULT_ROOT;
}

/** @param {string} dir @param {string[]} out */
function walk(dir, out) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.isFile() && !SKIP_FILES.has(entry.name) && !SKIP_SUFFIX.test(entry.name)) out.push(full);
    }
}

/** @param {string} value */
function sha1(value) {
    return crypto.createHash('sha1').update(value, 'utf8').digest('hex');
}

function main() {
    const root = rootFrom(process.argv.slice(2));
    const baselinePath = process.argv.includes('--baseline')
        ? path.resolve(process.argv[process.argv.indexOf('--baseline') + 1])
        : BASELINE;
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    const digests = new Set(
        Object.values(baseline.results ?? {}).flatMap((findings) => findings.map((finding) => finding.hashed_secret)),
    );

    const errors = [];
    const files = [];
    walk(root, files);
    for (const file of files.sort()) {
        const rel = path.relative(root, file);
        let text;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch {
            continue;
        }
        text.split('\n').forEach((line, index) => {
            if (line.includes('pragma: allowlist secret') || line.includes('detect-secrets')) return;
            for (const [label, pattern] of PATTERNS) {
                pattern.lastIndex = 0;
                for (const match of line.matchAll(pattern)) {
                    const value = match[0];
                    const digest = sha1(value);
                    if (!digests.has(digest)) {
                        errors.push(`${rel}:${index + 1}: new ${label} token (sha1 ${digest}) is not in ${path.basename(baselinePath)}`);
                    }
                }
            }
        });
    }

    if (errors.length > 0) {
        console.error('FAIL: new token pattern without a baseline entry');
        for (const error of errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    console.log(`secret baseline OK: ${files.length} files scanned, no new token patterns`);
}

main();
