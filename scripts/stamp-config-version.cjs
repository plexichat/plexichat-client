/**
 * Stamp the built ``config.js`` with the version in ``package.json``.
 *
 * ``public/config.js`` is the source template for the client's runtime config.
 * Vite copies it into ``dist/`` verbatim, so without this step the artifact
 * carries whatever literal a person last edited into the template -- and a
 * release that bumps ``package.json`` and forgets the template ships a bundle
 * that reports an older build than the one it was built from. That is not
 * hypothetical: a.1.0-131 shipped with a template saying a.1.0-124.
 *
 * The entry pages' ``/config.js?v=<hash>`` query is generated too (by the
 * ``fullCacheBust`` plugin, from a content hash of this file), so the version
 * only has to be right in one place here.
 *
 * ``dist/config.js`` matters even though every supported deployment overlays
 * its own copy at container start: a ``dist`` served as-is (``vite preview``,
 * a plain nginx without the bind mount, the release zip) reports the version
 * this stamp writes.
 *
 * The template in ``public/`` keeps its literal on purpose -- the dev server
 * serves it unstamped, and it is the file an operator reads to see what a
 * config looks like. ``tests/unit/version-strings.test.mjs`` pins that literal
 * to ``package.json`` so it cannot drift either.
 *
 * Usage:
 *   node scripts/stamp-config-version.cjs dist [--version 1.0.0a131]
 *
 * Exit codes: 0 when the directory was processed, 2 when the request or the
 * version is invalid.
 *
 * @module stamp-config-version
 */

'use strict';

const { existsSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:(a|b|rc)(\d+))?(?:\.post(\d+))?(?:\.dev(\d+))?(?:\+(.+))?$/;
const VERSION_LINE = /^(\s*version:\s*")([^"]*)(")/m;

const PACKAGE_JSON = resolve(__dirname, '..', 'package.json');

/** The client version from ``package.json`` -- the single source of truth. */
function packageVersion() {
    return JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')).version;
}

/**
 * Rewrite ``<dir>/config.js``'s version to ``version``.
 *
 * @param {string} dir - The built ``dist`` directory.
 * @param {string} version - The release version to stamp.
 * @returns {{changed: boolean, path?: string, previous?: string, reason?: string}}
 */
function stampConfigVersion(dir, version) {
    if (!VERSION_PATTERN.test(version)) {
        throw new Error(`not a release version: ${JSON.stringify(version)}`);
    }
    const file = join(dir, 'config.js');
    if (!existsSync(file)) return { changed: false, reason: 'no config.js in the build' };

    const source = readFileSync(file, 'utf8');
    const match = VERSION_LINE.exec(source);
    if (!match) return { changed: false, reason: 'config.js has no version field' };
    if (match[2] === version) return { changed: false, reason: 'already stamped' };

    // Replace only the first field, by offset: a config comment or a value
    // that happens to look like a version must not be touched.
    const start = match.index + match[1].length;
    const end = start + match[2].length;
    writeFileSync(file, source.slice(0, start) + version + source.slice(end));

    return { changed: true, path: file, previous: match[2] };
}

function parseArgs(argv) {
    const options = { dir: null, version: null };
    for (let i = 0; i < argv.length; i += 1) {
        const flag = argv[i];
        if (flag === '--version') {
            const value = argv[i + 1];
            if (value === undefined) throw new Error('--version needs a value');
            i += 1;
            options.version = value;
        } else if (flag.startsWith('--')) {
            throw new Error(`unknown argument: ${flag}`);
        } else if (options.dir === null) {
            options.dir = flag;
        } else {
            throw new Error(`unexpected argument: ${flag}`);
        }
    }
    if (!options.dir) throw new Error('a directory to stamp is required');
    if (options.version === null) options.version = packageVersion();
    if (!VERSION_PATTERN.test(options.version)) {
        throw new Error(`not a release version: ${JSON.stringify(options.version)}`);
    }
    return options;
}

function main(argv) {
    let options;
    try {
        options = parseArgs(argv);
    } catch (error) {
        console.error(`stamp-config-version: ${error.message}`);
        console.error('Usage: node scripts/stamp-config-version.cjs <dir> [--version 1.0.0a131]');
        return 2;
    }

    try {
        statSync(options.dir);
    } catch {
        console.error(`stamp-config-version: no such directory: ${options.dir}`);
        return 2;
    }

    const report = stampConfigVersion(options.dir, options.version);
    if (report.changed) {
        console.log(
            `stamp-config-version: config.js ${report.previous} -> ${options.version}`,
        );
    } else {
        console.log(`stamp-config-version: nothing to stamp (${report.reason})`);
    }
    return 0;
}

module.exports = {
    VERSION_PATTERN,
    packageVersion,
    parseArgs,
    stampConfigVersion,
};

if (require.main === module) {
    process.exitCode = main(process.argv.slice(2));
}
