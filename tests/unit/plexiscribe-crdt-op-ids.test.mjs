import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyOp,
    cloneDoc,
    createOtClient,
    diffBlocks,
    normalizeBlocks,
} from '../../src/js/plexiscribe/ot.js';

// PlexiScribe's OT layer carries two kinds of identity: the per-block ``id``
// (client-generated, but may be any string) and the Lamport ``client_id`` —
// which the collaboration layer sets from the user's snowflake id. Both are
// compared with strict equality and shipped as-is, so a value that is coerced
// through a JS Number (or left numeric through a JSON round-trip) stops
// matching its own op. These pin the exact-string contract.

const BIG = '9007199254740993'; // 2**53 + 1 as a decimal string
const BIG2 = '9007199254740995';

function block(id, type, content, styles) {
    return {
        id,
        type: type || 'paragraph',
        content: content == null ? '' : String(content),
        styles: styles || {},
    };
}

// The gateway stringifies snake_case id fields, so a numeric ``client_id``
// reaches the client as a string. Simulate that wire round-trip.
function throughGateway(op) {
    const wire = JSON.parse(JSON.stringify(op));
    if (wire.client_id != null) wire.client_id = String(wire.client_id);
    return wire;
}

test('a numeric client id is normalized so its echoed op is suppressed', () => {
    const client = createOtClient(12345, { blocks: [block('b1', 'paragraph', 'x')] });
    const op = client.localOp({ op_type: 'set_type', block_id: 'b1', type: 'h1' });

    assert.equal(typeof op.client_id, 'string');
    assert.equal(op.client_id, '12345');

    const echo = client.receiveRemote(throughGateway(op), 1);
    assert.equal(echo.applied, false);
    assert.equal(client.pending.length, 0);
});

test('a snowflake client id echoes exactly', () => {
    const client = createOtClient(BIG, { blocks: [block('b1', 'paragraph', 'x')] });
    const op = client.localOp({ op_type: 'set_type', block_id: 'b1', type: 'h1' });

    assert.equal(op.client_id, BIG);
    const wire = throughGateway(op);
    // The gateway stringify step must not have changed the exact digits.
    assert.equal(wire.client_id, BIG);

    const echo = client.receiveRemote(wire, 1);
    assert.equal(echo.applied, false);
    assert.equal(client.pending.length, 0);
});

test('block ids round-trip exactly through clone and diff', () => {
    const base = { blocks: [block(BIG, 'paragraph', 'hello')] };
    const cloned = cloneDoc(base);
    assert.equal(cloned.blocks[0].id, BIG);

    const ops = diffBlocks(base.blocks, [block(BIG, 'paragraph', 'hello world')]);
    const textOp = ops.find((op) => op.op_type === 'text');
    assert.ok(textOp, 'expected a text op');
    assert.equal(textOp.block_id, BIG);
});

test('applyOp addresses a block by its exact snowflake id', () => {
    const doc = { blocks: normalizeBlocks([block(BIG2, 'paragraph', 'hi')]) };
    applyOp(doc, { op_type: 'set_type', block_id: BIG2, type: 'blockquote' });
    assert.equal(doc.blocks[0].type, 'blockquote');
    assert.equal(doc.blocks[0].id, BIG2);
});
