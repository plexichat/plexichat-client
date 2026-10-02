import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RATCHET_WIRE_PREFIX,
  isRatchetEnvelope,
  setMessageRatchet,
  decryptMessageContent,
} from '../../src/js/features/message-decryption.js';

test('plaintext and legacy content pass through untouched', async () => {
  setMessageRatchet(null);
  const plain = { id: '1', content: 'hello' };
  assert.equal(await decryptMessageContent('42', plain), plain);

  const legacy = { id: '2', content: 'ENC:1:blob' };
  assert.equal(await decryptMessageContent('42', legacy), legacy);

  assert.equal(RATCHET_WIRE_PREFIX, 'ENC:3:');
  assert.equal(isRatchetEnvelope('ENC:3:x'), true);
  assert.equal(isRatchetEnvelope('ENC:2:x'), false);
  assert.equal(isRatchetEnvelope(null), false);
});

test('a v3 envelope is decrypted with the injected ratchet', async () => {
  const calls = [];
  setMessageRatchet({
    async decrypt(channelId, messageId, envelope) {
      calls.push([String(channelId), String(messageId), envelope]);
      return 'decrypted text';
    },
  });
  try {
    const out = await decryptMessageContent('42', {
      id: '9001',
      message_id: '9001',
      content: 'ENC:3:1:AAAA',
    });
    assert.equal(out.content, 'decrypted text');
    assert.deepEqual(calls, [['42', '9001', 'ENC:3:1:AAAA']]);
  } finally {
    setMessageRatchet(null);
  }
});

test('a v3 envelope with no ratchet fails closed', async () => {
  setMessageRatchet(null);
  const out = await decryptMessageContent('42', {
    id: '3',
    content: 'ENC:3:1:AAAA',
  });
  assert.equal(out.content, null);
});

test('a decryption failure fails closed instead of leaking ciphertext', async () => {
  setMessageRatchet({
    async decrypt() {
      throw new Error('bad tag');
    },
  });
  try {
    const out = await decryptMessageContent('42', {
      id: '4',
      content: 'ENC:3:1:AAAA',
    });
    assert.equal(out.content, null);
  } finally {
    setMessageRatchet(null);
  }
});
