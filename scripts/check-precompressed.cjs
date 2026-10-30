/**
 * Fail when a shippable asset has no pre-built gzip twin.
 *
 * The client image leans on nginx's `gzip_static`: if `<file>.gz` is missing,
 * nginx silently serves the uncompressed file instead, so a regression in
 * `scripts/precompress.cjs` (a deleted plugin, a new asset extension, a build
 * that stopped calling it) ships an uncompressed deployment with nothing red
 * anywhere. This checks the built `dist/` against the same rules the
 * precompressor uses, and verifies each twin actually decompresses back to the
 * file it claims to replace.
 *
 * Usage:
 *   node scripts/check-precompressed.cjs dist [--min-bytes 1024]
 *
 * Exit codes: 0 when every eligible file has a valid twin, 1 when one does not,
 * 2 when the request itself is wrong (no directory, bad flag).
 *
 * @module check-precompressed
 */
'use strict';

const { readFileSync, statSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { extname, join, relative, sep } = require('node:path');

const {
    COMPRESSIBLE_EXTENSIONS,
    DEFAULT_MIN_BYTES,
    NO_TWIN,
    collectFiles,
    parseArgs,
} = require('./precompress.cjs');

/**
 * Every file that must have a `.gz` twin, as paths relative to ``dir``.
 * @param {string} dir
 * @param {{minBytes?: number, extensions?: Set<string>}} [options]
 * @returns {string[]}
 */
function expectedTwins(dir, options = {}) {
    const minBytes = options.minBytes === undefined ? DEFAULT_MIN_BYTES : options.minBytes;
    const extensions = options.extensions || COMPRESSIBLE_EXTENSIONS;

    const expected = [];
    for (const file of collectFiles(dir)) {
        if (!extensions.has(extname(file).toLowerCase())) continue;
        if (NO_TWIN.has(relative(dir, file).split(sep).join('/'))) continue;
        if (statSync(file).size < minBytes) continue;
        expected.push(relative(dir, file).split(sep).join('/'));
    }
    return expected;
}

/**
 * Problems that would make the image serve an uncompressed asset.
 *
 * A twin that is not smaller than its original is reported too: `gzip_static`
 * would happily serve a larger body, which is the same bug with extra bytes.
 *
 * @param {string} dir
 * @param {{minBytes?: number, extensions?: Set<string>}} [options]
 * @returns {{checked: number, problems: string[]}}
 */
function checkDir(dir, options = {}) {
    const problems = [];
    const expected = expectedTwins(dir, options);

    for (const relativePath of expected) {
        const original = join(dir, relativePath);
        const twin = `${original}.gz`;
        let gz;
        try {
            gz = readFileSync(twin);
        } catch {
            problems.push(`${relativePath}: no .gz twin`);
            continue;
        }
        const raw = readFileSync(original);
        if (gz.length >= raw.length) {
            problems.push(
                `${relativePath}: twin is not smaller (${raw.length} -> ${gz.length} bytes)`,
            );
            continue;
        }
        let unpacked;
        try {
            unpacked = gunzipSync(gz);
        } catch (error) {
            problems.push(`${relativePath}: twin is not valid gzip (${error.message})`);
            continue;
        }
        if (!unpacked.equals(raw)) {
            problems.push(`${relativePath}: twin is stale (does not match the file)`);
        }
    }

    return { checked: expected.length, problems };
}

function main(argv) {
    let options;
    try {
        options = parseArgs(argv);
    } catch (error) {
        console.error(`check-precompressed: ${error.message}`);
        console.error(
            'Usage: node scripts/check-precompressed.cjs <dir> [--min-bytes 1024]',
        );
        return 2;
    }

    try {
        statSync(options.dir);
    } catch {
        console.error(`check-precompressed: no such directory: ${options.dir}`);
        return 2;
    }

    const { checked, problems } = checkDir(options.dir, options);
    if (problems.length > 0) {
        console.error(
            `check-precompressed: ${problems.length} of ${checked} asset(s) would be served `
            + 'uncompressed:',
        );
        for (const problem of problems) console.error(`  ${problem}`);
        console.error(
            'Re-run the build (npm run build) or check scripts/precompress.cjs; '
            + 'nginx falls back to the plain file when the .gz is missing.',
        );
        return 1;
    }

    console.log(
        `check-precompressed: ${checked} asset(s) have a valid .gz twin`,
    );
    return 0;
}

module.exports = {
    checkDir,
    expectedTwins,
};

if (require.main === module) {
    process.exitCode = main(process.argv.slice(2));
}
