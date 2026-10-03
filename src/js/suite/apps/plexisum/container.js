/**
 * PlexiSum container format (client side).
 *
 * A ``.plexisum`` file is a PlexiSum *container* — a zstd-compressed SQLite
 * database wrapped with a header and a SHA-256 integrity footer. This module
 * mirrors ``plexichat/src/core/suite/sum/container.py`` so a workbook file can
 * be decoded/encoded in the browser without the server.
 *
 * Layout:
 *
 *     Header (16 bytes):  "PXSM" + version(u8=1) + compression(u8) + flags(u8)
 *                         + 9 reserved bytes
 *     Body:               zstd-compressed (or raw) payload
 *                         (payload = db_bytes, or [db_len:4][db_bytes][wal])
 *     Footer (32 bytes):  SHA-256 of the *uncompressed* payload
 */

const MAGIC = 'PXSM';
const HEADER_SIZE = 16;
const CHECKSUM_SIZE = 32;
const VERSION = 1;

// Decompression-bomb guard, mirroring the server's ``MAX_DECOMPRESSED_SIZE``:
// a crafted ``.plexisum`` file can compress to a few kilobytes and expand to
// gigabytes, so decoding is streamed and aborts as soon as the output would
// pass this ceiling instead of materialising the whole payload first.
export const MAX_DECOMPRESSED_SIZE = 64 * 1024 * 1024;

export const COMPRESS_NONE = 0;
export const COMPRESS_ZSTD = 1;
const FLAG_WAL = 1 << 0;

function toU8(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new Uint8Array(data);
}

function concat(...arrays) {
    const total = arrays.reduce((n, a) => n + a.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
        out.set(a, offset);
        offset += a.length;
    }
    return out;
}

async function sha256(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return new Uint8Array(digest);
}

function bytesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * Decompress zstd *data* under a size ceiling.
 *
 * fzstd's one-shot ``decompress`` allocates the full output up front, so a
 * small compressed bomb expands without bound before any size check runs. The
 * streaming ``Decompress`` class hands over each output chunk as it is
 * produced; the handler aborts the moment the cumulative size would pass
 * *maxOutputSize*, so the allocation stays bounded.
 *
 * @param {Uint8Array} data - The compressed body.
 * @param {number} maxOutputSize - The largest payload to accept, in bytes.
 * @returns {Promise<Uint8Array>} The decompressed payload.
 * @throws {Error} When the output would exceed the ceiling or the stream is invalid.
 */
async function decompressBounded(data, maxOutputSize) {
    const { Decompress } = await import('fzstd');
    const parts = [];
    let total = 0;
    let overflow = false;
    const decompressor = new Decompress((chunk) => {
        total += chunk.length;
        if (total > maxOutputSize) {
            // Throwing from the handler unwinds ``push`` at the chunk that
            // crossed the ceiling, so the stream stops there instead of
            // building the rest of the payload.
            overflow = true;
            throw new Error('Decompressed container exceeds size limit');
        }
        parts.push(chunk);
    });
    try {
        decompressor.push(data, true);
    } catch (error) {
        if (overflow) {
            throw new Error(
                `Decompressed container exceeds size limit (${total} > ${maxOutputSize})`,
                { cause: error },
            );
        }
        throw new Error(`Invalid zstandard payload: ${error.message}`, { cause: error });
    }
    return concat(...parts);
}

/**
 * Decode a PlexiSum container into its raw SQLite bytes.
 * @param {Uint8Array|ArrayBuffer|Array} data
 * @param {{maxDecompressedSize?: number}} [options] - Overrides the
 *   decompression ceiling (the server's own ``decode_container`` takes the
 *   same bound as a parameter; a test uses a small one).
 * @returns {Promise<{dbBytes: Uint8Array, walBytes: Uint8Array|null, metadata: Object}>}
 */
export async function decodeContainer(data, options = {}) {
    const maxDecompressedSize = options.maxDecompressedSize ?? MAX_DECOMPRESSED_SIZE;
    const bytes = toU8(data);
    if (bytes.length < HEADER_SIZE + CHECKSUM_SIZE) {
        throw new Error('Data too short to be a valid PlexiSum container');
    }
    for (let i = 0; i < MAGIC.length; i += 1) {
        if (bytes[i] !== MAGIC.charCodeAt(i)) {
            throw new Error(`Invalid magic: expected ${MAGIC}`);
        }
    }
    const version = bytes[4];
    if (version !== VERSION) {
        throw new Error(`Unsupported container version: ${version}`);
    }
    const compression = bytes[5];
    const flags = bytes[6];
    const storedChecksum = bytes.slice(bytes.length - CHECKSUM_SIZE);
    const compressedBody = bytes.slice(HEADER_SIZE, bytes.length - CHECKSUM_SIZE);

    let payload;
    if (compression === COMPRESS_ZSTD) {
        payload = await decompressBounded(compressedBody, maxDecompressedSize);
    } else if (compression === COMPRESS_NONE) {
        payload = compressedBody;
    } else {
        throw new Error(`Unknown compression mode: ${compression}`);
    }

    const actual = await sha256(payload);
    if (!bytesEqual(actual, storedChecksum)) {
        throw new Error('Container checksum mismatch (data corrupted)');
    }

    const hasWal = Boolean(flags & FLAG_WAL);
    let dbBytes;
    let walBytes = null;
    if (hasWal) {
        if (payload.length < 4) throw new Error('WAL payload too short');
        const dbLen = ((payload[0] << 24) | (payload[1] << 16) | (payload[2] << 8) | payload[3]) >>> 0;
        dbBytes = payload.slice(4, 4 + dbLen);
        walBytes = payload.slice(4 + dbLen);
    } else {
        dbBytes = payload;
    }

    return {
        dbBytes,
        walBytes,
        metadata: {
            version,
            compression,
            flags,
            has_wal: hasWal,
            uncompressed_size: payload.length,
            compressed_size: compressedBody.length,
        },
    };
}

/**
 * Encode raw SQLite bytes into a PlexiSum container.
 *
 * The browser build only bundles fzstd's *decompressor*, so local saves use
 * ``COMPRESS_NONE`` (uncompressed) by default — a valid container the server
 * decodes on upload. ``COMPRESS_ZSTD`` is honoured when a compressor is
 * available.
 *
 * @param {Uint8Array|ArrayBuffer|Array} dbBytes
 * @param {{compression?: number, walBytes?: Uint8Array|null}} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function encodeContainer(dbBytes, options = {}) {
    const compression = options.compression === undefined ? COMPRESS_NONE : options.compression;
    const walBytes = options.walBytes;

    let payload;
    let flags = 0;
    if (walBytes && walBytes.length) {
        flags = FLAG_WAL;
        const dbLen = new Uint8Array(4);
        new DataView(dbLen.buffer).setUint32(0, toU8(dbBytes).length, false);
        payload = concat(dbLen, toU8(dbBytes), toU8(walBytes));
    } else {
        payload = toU8(dbBytes);
    }

    const checksum = await sha256(payload);

    let body;
    let compressionByte;
    if (compression === COMPRESS_ZSTD) {
        const zstd = await import('fzstd');
        if (typeof zstd.compress !== 'function') {
            throw new Error('zstd compression is not available in this environment');
        }
        body = zstd.compress(payload);
        compressionByte = COMPRESS_ZSTD;
    } else if (compression === COMPRESS_NONE) {
        body = payload;
        compressionByte = COMPRESS_NONE;
    } else {
        throw new Error(`Unknown compression mode: ${compression}`);
    }

    const header = new Uint8Array(HEADER_SIZE);
    for (let i = 0; i < MAGIC.length; i += 1) header[i] = MAGIC.charCodeAt(i);
    header[4] = VERSION;
    header[5] = compressionByte;
    header[6] = flags;

    return concat(header, body, checksum);
}
