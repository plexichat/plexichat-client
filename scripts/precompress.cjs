/**
 * Pre-compress the built client with gzip.
 *
 * The client image serves the bundle from nginx, which is the one place
 * compression can be paid for once instead of per request: every file here is
 * content-hashed and cached immutable, so a `.gz` written at build time is
 * served for the lifetime of the image. nginx's `gzip_static` picks it when the
 * browser advertises `Accept-Encoding: gzip` and falls back to the plain file
 * otherwise.
 *
 * Why gzip and not brotli: the official nginx image has no brotli module, and
 * alpine's `nginx-mod-http-brotli` is built against a different nginx build
 * than the image ships (`nginx-1.30.6-r1` vs the module's `=1.30.6-r0`), so
 * `brotli_static` cannot be enabled without replacing the base image. Cloudflare
 * -- in front of app.plexichat.com -- re-encodes with brotli at the edge
 * regardless of what the origin sends, and every other deployment gets gzip,
 * which every browser since the 1990s supports.
 *
 * Skipped on purpose:
 *   - already-compressed formats (png/jpg/webp/avif/woff2/zip/mp4...),
 *   - sourcemaps (.map): devtools-only and huge, they would add minutes to the
 *     build and megabytes to the image for a request nobody repeats,
 *   - the runtime configuration (`config.js`, see NO_TWIN below),
 *   - anything under --min-bytes, where the gzip header and the extra request
 *     copy cost more than the saving,
 *   - anything that does not actually get smaller.
 *
 * Usage:
 *   node scripts/precompress.cjs dist [--min-bytes 1024] [--level 9]
 *
 * Exit codes: 0 when the directory was processed, 2 when it does not exist.
 *
 * @module precompress
 */
'use strict';

const { readdirSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { extname, join, relative, sep } = require('node:path');
const { gzipSync } = require('node:zlib');

/**
 * Extensions worth compressing. Everything absent from this list is either
 * already compressed or not served to browsers (see the module comment).
 */
const COMPRESSIBLE_EXTENSIONS = new Set([
    '.css',
    '.html',
    '.htm',
    '.js',
    '.mjs',
    '.json',
    '.svg',
    '.txt',
    '.xml',
    '.webmanifest',
    '.wasm',
]);

const DEFAULT_MIN_BYTES = 1024;
const DEFAULT_LEVEL = 9;

/**
 * Files that must never get a ``.gz`` twin, as paths from the directory root.
 *
 * ``config.js`` is the client's runtime configuration. The image ships a build
 * template of it, but docker-compose overlays the deployment's own file on top
 * at container start (``docker/runtime/client-config.js``), so a build-time
 * twin describes bytes that are not the ones served: with ``gzip_static on``
 * nginx answered ``/config.js`` with that twin and the client kept reporting
 * the version it was built from. The nginx config turns ``gzip_static`` off for
 * this location too; not writing the twin means there is nothing stale to
 * serve, and the checker below does not demand one.
 */
const NO_TWIN = new Set(['config.js']);

/**
 * Every regular file under ``dir``, recursively.
 * @param {string} dir
 * @param {string[]} [out]
 * @returns {string[]} Absolute paths.
 */
function collectFiles(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) collectFiles(full, out);
        else if (entry.isFile()) out.push(full);
    }
    return out;
}

/**
 * Write a ``<file>.gz`` next to every file worth compressing.
 *
 * @param {string} dir - Directory to walk (the Vite ``dist`` output).
 * @param {{minBytes?: number, level?: number, extensions?: Set<string>}} [options]
 * @returns {{compressed: string[], skipped: number, rawBytes: number, gzBytes: number}}
 *     ``compressed`` holds paths relative to ``dir`` with POSIX separators, so
 *     the summary is stable across platforms.
 */
function precompressDir(dir, options = {}) {
    const minBytes = options.minBytes === undefined ? DEFAULT_MIN_BYTES : options.minBytes;
    const level = options.level === undefined ? DEFAULT_LEVEL : options.level;
    const extensions = options.extensions || COMPRESSIBLE_EXTENSIONS;

    const report = { compressed: [], skipped: 0, rawBytes: 0, gzBytes: 0 };

    for (const file of collectFiles(dir)) {
        const relativePath = relative(dir, file).split(sep).join('/');
        const extension = extname(file).toLowerCase();
        if (!extensions.has(extension) || NO_TWIN.has(relativePath)) {
            report.skipped += 1;
            continue;
        }
        const raw = readFileSync(file);
        if (raw.length < minBytes) {
            report.skipped += 1;
            continue;
        }
        const gz = gzipSync(raw, { level });
        if (gz.length >= raw.length) {
            // Incompressible content: a larger file with a gzip header gains
            // nothing, and gzip_static would still serve it.
            report.skipped += 1;
            continue;
        }
        writeFileSync(`${file}.gz`, gz);
        report.compressed.push(relativePath);
        report.rawBytes += raw.length;
        report.gzBytes += gz.length;
    }

    return report;
}

function parseArgs(argv) {
    const options = { dir: null, minBytes: DEFAULT_MIN_BYTES, level: DEFAULT_LEVEL };
    for (let i = 0; i < argv.length; i += 1) {
        const flag = argv[i];
        const value = argv[i + 1];
        const needsValue = () => {
            if (value === undefined) throw new Error(`${flag} needs a value`);
            i += 1;
            return value;
        };
        if (flag === '--min-bytes') {
            options.minBytes = Number.parseInt(needsValue(), 10);
            if (!Number.isInteger(options.minBytes) || options.minBytes < 0) {
                throw new Error('--min-bytes must be a non-negative integer');
            }
        } else if (flag === '--level') {
            options.level = Number.parseInt(needsValue(), 10);
            if (!Number.isInteger(options.level) || options.level < 1 || options.level > 9) {
                throw new Error('--level must be an integer between 1 and 9');
            }
        } else if (flag.startsWith('--')) {
            throw new Error(`unknown argument: ${flag}`);
        } else if (options.dir === null) {
            options.dir = flag;
        } else {
            throw new Error(`unexpected argument: ${flag}`);
        }
    }
    if (!options.dir) throw new Error('a directory to compress is required');
    return options;
}

function main(argv) {
    let options;
    try {
        options = parseArgs(argv);
    } catch (error) {
        console.error(`precompress: ${error.message}`);
        console.error('Usage: node scripts/precompress.cjs <dir> [--min-bytes 1024] [--level 9]');
        return 2;
    }

    try {
        statSync(options.dir);
    } catch {
        console.error(`precompress: no such directory: ${options.dir}`);
        return 2;
    }

    const report = precompressDir(options.dir, options);
    const saved = report.rawBytes - report.gzBytes;
    const percent = report.rawBytes ? ((saved / report.rawBytes) * 100).toFixed(1) : '0.0';
    console.log(
        `precompress: ${report.compressed.length} file(s) gzipped, `
        + `${(report.rawBytes / 1024).toFixed(0)} KiB -> ${(report.gzBytes / 1024).toFixed(0)} KiB `
        + `(${percent}% smaller), ${report.skipped} left alone`,
    );
    return 0;
}

module.exports = {
    COMPRESSIBLE_EXTENSIONS,
    DEFAULT_LEVEL,
    DEFAULT_MIN_BYTES,
    NO_TWIN,
    collectFiles,
    parseArgs,
    precompressDir,
};

if (require.main === module) {
    process.exitCode = main(process.argv.slice(2));
}
