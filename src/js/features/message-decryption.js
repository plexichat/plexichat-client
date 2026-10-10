/**
 * Guarded ratchet decryption for message content.
 *
 * The server decrypts message content for REST/WebSocket responses, so this
 * is a no-op for normal traffic. It exists so a v3 channel-ratchet envelope
 * (`ENC:3:`) — served by a deployment that hands out ciphertext, or found in
 * a cached/forwarded blob — is decrypted with the channel interval before
 * rendering, instead of showing raw ciphertext as if it were text.
 *
 * Intentionally import-free: the ratchet is injected via
 * :func:`setMessageRatchet` so the helper stays unit-testable in isolation.
 *
 * @module features/message-decryption
 */

export const RATCHET_WIRE_PREFIX = 'ENC:3:';

/** @type {{decrypt: (channelId: any, messageId: any, envelope: string) => Promise<string>}|null} */
let _ratchet = null;

/**
 * Inject the ratchet used to decrypt envelopes. Pass null to disable.
 * @param {object|null} ratchet
 */
export function setMessageRatchet(ratchet) {
  _ratchet = ratchet || null;
}

/**
 * Whether a content string is a v3 ratchet envelope.
 * @param {*} content
 * @returns {boolean}
 */
export function isRatchetEnvelope(content) {
  return typeof content === 'string' && content.startsWith(RATCHET_WIRE_PREFIX);
}

/**
 * Return ``message`` with its content decrypted when it is a v3 ratchet
 * envelope. Any other content (plaintext, legacy ``ENC:1``/``ENC:2``
 * envelopes) is returned unchanged.
 *
 * Fail-closed: if the envelope cannot be decrypted (no ratchet injected or
 * the AEAD/AAD check fails), ``content`` is set to ``null`` rather than
 * leaving ciphertext to be rendered as text.
 *
 * @param {string|number} channelId
 * @param {object} message
 * @returns {Promise<object>}
 */
export async function decryptMessageContent(channelId, message) {
  if (!message || !isRatchetEnvelope(message.content)) {
    return message;
  }
  if (!_ratchet) {
    console.warn(
      'decryptMessageContent: no ratchet available; dropping ENC:3 content',
      message.id,
    );
    return { ...message, content: null };
  }
  const messageId = message.message_id ?? message.id;
  try {
    const plaintext = await _ratchet.decrypt(
      channelId,
      messageId,
      message.content,
    );
    return { ...message, content: plaintext };
  } catch (e) {
    console.warn(
      'decryptMessageContent: failed to decrypt ratchet message',
      message.id,
      e,
    );
    return { ...message, content: null };
  }
}
