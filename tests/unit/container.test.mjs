import test from 'node:test';
import assert from 'node:assert/strict';

import {
    decodeContainer,
    encodeContainer,
    COMPRESS_NONE,
    COMPRESS_ZSTD,
} from '../../src/js/suite/apps/plexisum/container.js';

// A real container produced by the server (`encode_container` with zstandard),
// payload = b'hello plexisum sqlite payload'.
const ZSTD_B64 = 'UFhTTQEBAAAAAAAAAAAAACi1L/0gHekAAGhlbGxvIHBsZXhpc3VtIHNxbGl0ZSBwYXlsb2FkqdjUpY3A9fR87VVxnY/Hxi2LW9mI87JZIr8xCt4PTow=';
const PAYLOAD = new TextEncoder().encode('hello plexisum sqlite payload');

function b64ToU8(b64) {
    return new Uint8Array(Buffer.from(b64, 'base64'));
}

test('decodes a server-produced zstd container', async () => {
    const { dbBytes, walBytes, metadata } = await decodeContainer(b64ToU8(ZSTD_B64));
    assert.deepEqual(dbBytes, PAYLOAD);
    assert.equal(walBytes, null);
    assert.equal(metadata.compression, COMPRESS_ZSTD);
    assert.equal(metadata.has_wal, false);
});

test('round-trips an uncompressed container', async () => {
    const encoded = await encodeContainer(PAYLOAD, { compression: COMPRESS_NONE });
    const { dbBytes } = await decodeContainer(encoded);
    assert.deepEqual(dbBytes, PAYLOAD);
});

test('round-trips a WAL container', async () => {
    const db = new TextEncoder().encode('db-bytes');
    const wal = new TextEncoder().encode('wal-bytes');
    const encoded = await encodeContainer(db, { compression: COMPRESS_NONE, walBytes: wal });
    const { dbBytes, walBytes, metadata } = await decodeContainer(encoded);
    assert.deepEqual(dbBytes, db);
    assert.deepEqual(walBytes, wal);
    assert.equal(metadata.has_wal, true);
});

test('rejects bad magic', async () => {
    const bytes = b64ToU8(ZSTD_B64).slice();
    bytes[0] = 0x58; // 'X'
    await assert.rejects(() => decodeContainer(bytes), /Invalid magic/);
});

test('rejects truncated data', async () => {
    await assert.rejects(
        () => decodeContainer(new Uint8Array(5)),
        /too short/,
    );
});

test('rejects checksum mismatch', async () => {
    const bytes = b64ToU8(ZSTD_B64).slice();
    // Corrupt the footer checksum.
    bytes[bytes.length - 1] ^= 0xff;
    await assert.rejects(() => decodeContainer(bytes), /checksum mismatch/);
});

test('rejects unknown compression mode', async () => {
    const encoded = await encodeContainer(PAYLOAD, { compression: COMPRESS_NONE });
    encoded[5] = 99;
    await assert.rejects(() => decodeContainer(encoded), /Unknown compression mode/);
});

test('zstd compression is rejected when no compressor is bundled', async () => {
    // fzstd ships a decompressor only, so COMPRESS_ZSTD must fail clearly.
    await assert.rejects(
        () => encodeContainer(PAYLOAD, { compression: COMPRESS_ZSTD }),
        /not available/,
    );
});
