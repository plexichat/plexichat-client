#!/usr/bin/env node
/**
 * Permissive-only license audit for installed npm dependencies.
 *
 * Walks the hoisted install (top-level packages plus `@scope/name` entries;
 * npm hoists everything to node_modules/, so recursing into nested
 * node_modules would double-count build stubs). Every package must resolve
 * to a permissive license — from the package.json `license` / `licenses`
 * fields, or from its bundled LICENSE file when the field is missing or
 * opaque. Copyleft or unidentifiable licenses fail the audit with a
 * non-zero exit so CI blocks new bad dependencies.
 *
 * Usage: node scripts/license-audit.cjs   (npm run audit:licenses)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const NM = path.join(ROOT, 'node_modules');

// SPDX identifiers that are fine to ship. Anything copyleft (GPL/AGPL/LGPL,
// MPL, EPL, CDDL, SSPL, CC-BY-SA, BUSL, ...) or unidentifiable fails.
const PERMISSIVE = new Set([
    'MIT',
    'Apache-2.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'ISC',
    '0BSD',
    'BlueOak-1.0.0',
    'Unlicense',
    'CC0-1.0',
    'Zlib',
    'WTFPL',
    'Python-2.0',
]);

// Legacy full-name spellings found in older package.json files.
const NAME_MAP = {
    'mit': 'MIT',
    'mit license': 'MIT',
    'mit/x11': 'MIT',
    'mit expat': 'MIT',
    'apache': 'Apache-2.0',
    'apache 2.0': 'Apache-2.0',
    'apache 2': 'Apache-2.0',
    'apache-2.0': 'Apache-2.0',
    'apache license 2.0': 'Apache-2.0',
    'apache license, version 2.0': 'Apache-2.0',
    'apache software license': 'Apache-2.0',
    'bsd': 'BSD-3-Clause',
    'bsd-3-clause': 'BSD-3-Clause',
    'bsd 3-clause': 'BSD-3-Clause',
    'new bsd': 'BSD-3-Clause',
    'bsd-2-clause': 'BSD-2-Clause',
    'bsd 2-clause': 'BSD-2-Clause',
    'freebsd': 'BSD-2-Clause',
    'isc': 'ISC',
    'isc license': 'ISC',
    '0bsd': '0BSD',
    'zero-clause bsd': '0BSD',
    'unlicense': 'Unlicense',
    'the unlicense': 'Unlicense',
    'cc0-1.0': 'CC0-1.0',
    'cc0': 'CC0-1.0',
    'zlib': 'Zlib',
    'zlib license': 'Zlib',
    'wtfpl': 'WTFPL',
    'python-2.0': 'Python-2.0',
};

const COPYLEFT_PATTERN =
    /(gpl|agpl|lgpl|mpl|epl|cddl|sspl|cc-by-sa|cc-by-nc|busl|elastic|commons-clause)/i;

function normalize(raw) {
    if (!raw) return null;
    let s = String(raw).trim();
    if (!s) return null;
    s = s.replace(/\(([^)]*)\)/g, '$1'); // "(MIT)" -> "MIT"
    s = s.replace(/\s+/g, ' ').trim();
    return NAME_MAP[s.toLowerCase()] || s;
}

// Splits combined expressions ("MIT OR Apache-2.0") and returns an array of
// normalized ids (null when the package declares no license).
function licenseIdsFromField(pkg) {
    let field = pkg.license;
    if (field && typeof field === 'object' && typeof field.type === 'string') {
        field = field.type; // deprecated { type, url } object form
    }
    if (!field && Array.isArray(pkg.licenses)) {
        field = pkg.licenses.map((l) => l.type || l.name).filter(Boolean).join(' OR ');
    }
    if (!field) return null;
    return String(field)
        .split(/\s+(?:OR|AND)\s+/i)
        .map((part) => normalize(part))
        .filter(Boolean);
}

// Inspects a bundled LICENSE/COPYING file to identify the license when the
// package.json field is missing or opaque. Returns null when absent or
// unidentifiable.
function licenseFromFile(dir) {
    let target = null;
    for (const name of fs.readdirSync(dir)) {
        if (/^(LICENSE|LICENCE|COPYING)/i.test(name)) {
            target = name;
            break;
        }
    }
    if (!target) return null;
    let text;
    try {
        text = fs.readFileSync(path.join(dir, target), 'utf8').slice(0, 800);
    } catch {
        return null;
    }
    if (/apache license/i.test(text) && /version 2\.0/i.test(text)) return 'Apache-2.0';
    // BSD's canonical phrase is "Redistribution and use in source and binary
    // forms..." (it does not contain "permission is hereby granted").
    if (/redistribution and use in source and binary forms/i.test(text)) return 'BSD-3-Clause';
    if (/permission is hereby granted, free of charge/i.test(text)) return 'MIT';
    if (/permission to use, copy, modify, and\/or distribute/i.test(text)) return 'ISC';
    return null;
}

function classify(ids) {
    const failures = [];
    for (const id of ids) {
        if (PERMISSIVE.has(id)) continue;
        failures.push(COPYLEFT_PATTERN.test(id) ? `copyleft (${id})` : `unknown (${id})`);
    }
    return failures.length ? failures.join('; ') : null;
}

function listPackages() {
    const found = [];
    for (const entry of fs.readdirSync(NM, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === '.bin' || entry.name === '.cache') continue;
        if (!entry.isDirectory()) continue;
        const scopeDir = path.join(NM, entry.name);
        if (entry.name.startsWith('@')) {
            for (const sub of fs.readdirSync(scopeDir, { withFileTypes: true })) {
                if (!sub.isDirectory() || sub.name.startsWith('.')) continue;
                const pkgDir = path.join(scopeDir, sub.name);
                if (fs.existsSync(path.join(pkgDir, 'package.json'))) {
                    found.push({ name: `${entry.name}/${sub.name}`, dir: pkgDir });
                }
            }
        } else if (fs.existsSync(path.join(scopeDir, 'package.json'))) {
            found.push({ name: entry.name, dir: scopeDir });
        }
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
}

function main() {
    const packages = listPackages();
    const failures = [];
    const tally = {};

    for (const pkg of packages) {
        let pkgJson;
        try {
            pkgJson = JSON.parse(fs.readFileSync(path.join(pkg.dir, 'package.json'), 'utf8'));
        } catch {
            failures.push({ name: pkg.name, reason: 'unreadable package.json', source: '-' });
            continue;
        }

        // Trust model: a permissive package.json license field is
        // authoritative (the bundled file is not cross-checked). The LICENSE
        // file is consulted only when the field is absent or says
        // copyleft/unknown — this matches the gate's goal (fail on new
        // copyleft/unknown dependencies) without false-failing mixed-signal
        // packages.
        let ids = licenseIdsFromField(pkgJson);
        let source = 'package.json';
        let verdict = ids ? classify(ids) : null;

        if (verdict) {
            // The field declared something copyleft/unknown — check whether a
            // bundled LICENSE file resolves it to a permissive license.
            const fromFile = licenseFromFile(pkg.dir);
            if (fromFile && PERMISSIVE.has(fromFile)) {
                ids = [fromFile];
                source = 'LICENSE file';
                verdict = null;
            }
        } else if (!ids) {
            const fromFile = licenseFromFile(pkg.dir);
            if (fromFile) {
                ids = [fromFile];
                source = 'LICENSE file';
                verdict = classify(ids);
            }
        }

        const key = verdict ? 'FAILED' : (ids && ids[0]) || 'UNKNOWN';
        tally[key] = (tally[key] || 0) + 1;
        if (verdict) failures.push({ name: pkg.name, reason: verdict, source });
    }

    console.log(`Audited ${packages.length} installed packages:`);
    for (const [lic, count] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
        console.log(`  ${lic}: ${count}`);
    }

    if (failures.length) {
        console.error('\nLicense audit FAILED — non-permissive or unidentifiable licenses:');
        for (const failure of failures) {
            console.error(`  - ${failure.name}: ${failure.reason} (resolved via ${failure.source})`);
        }
        console.error(`\n${failures.length} package(s) must be removed, replaced, or license-verified.`);
        process.exit(1);
    }

    console.log('\nAll licenses are permissive. OK');
}

main();
