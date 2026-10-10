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

// A real zstd container whose payload is 100,000 bytes of "x": it compresses
// to ~70 bytes, the shape of a decompression bomb. Produced by the server's
// ``encode_container``. Its checksum is genuine, so a successful decode would
// have to materialise the whole payload -- which the size ceiling prevents.
const BOMB_B64 = 'UFhTTQEBAAAAAAAAAAAAACi1L/2goIYBAFUAABB4eAEAm4Y5wALWnmiYgVeDMnIwWq8h9FPIADRuijZA22V44mAhVULl1A==';
const BOMB_PAYLOAD_SIZE = 100000;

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

test('a decompression bomb is rejected at the size ceiling', async () => {
    // A ~70-byte compressed body that expands to 100,000 bytes: the one-shot
    // decompress() allocated the whole payload before any size check ran.
    // Decoding is streamed under MAX_DECOMPRESSED_SIZE now, so a small ceiling
    // rejects the bomb instead of materialising it.
    const container = b64ToU8(BOMB_B64);
    await assert.rejects(
        () => decodeContainer(container, { maxDecompressedSize: 1000 }),
        /exceeds size limit/,
    );
    // The same container decodes under a ceiling it fits beneath, so the
    // guard is a ceiling and not a blanket rejection of zstd.
    const { dbBytes } = await decodeContainer(container, {
        maxDecompressedSize: BOMB_PAYLOAD_SIZE,
    });
    assert.equal(dbBytes.length, BOMB_PAYLOAD_SIZE);
});

test('the size ceiling is a boundary, not an off-by-one', async () => {
    // The guard aborts only once the cumulative output would *pass* the
    // ceiling, so the bomb decodes at a ceiling equal to its payload and is
    // rejected one byte below it.
    const container = b64ToU8(BOMB_B64);
    const { dbBytes } = await decodeContainer(container, {
        maxDecompressedSize: BOMB_PAYLOAD_SIZE,
    });
    assert.equal(dbBytes.length, BOMB_PAYLOAD_SIZE);

    await assert.rejects(
        () => decodeContainer(container, { maxDecompressedSize: BOMB_PAYLOAD_SIZE - 1 }),
        /exceeds size limit/,
    );
});
