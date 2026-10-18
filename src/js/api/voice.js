/**
 * @fileoverview Voice message methods.
 * @module api/voice
 */

import { request, requestUpload } from './core.js';

/**
 * Send a voice message (metadata only).
 * @param {string|number} conversationId
 * @param {number} durationMs
 * @param {string} filename
 * @param {string} contentType
 * @param {number} size
 * @param {string} url
 * @param {Array<number>} [waveform]
 * @returns {Promise<ApiResponse<{success: boolean, voice_message: Object}>>}
 */
async function sendVoiceMessage(
  conversationId,
  durationMs,
  filename,
  contentType,
  size,
  url,
  waveform = null,
) {
  const data = {
    conversation_id: conversationId,
    duration_ms: durationMs,
    filename,
    content_type: contentType,
    size,
    url,
  };
  if (waveform) data.waveform = waveform;
  return request("POST", "/features/voice-messages", data);
}

/**
 * Upload a voice message file.
 * @param {string|number} conversationId
 * @param {number} durationMs
 * @param {Blob} audioBlob
 * @param {Array<number>} [waveform]
 * @returns {Promise<ApiResponse<{success: boolean, voice_message: Object}>>}
 */
async function uploadVoiceMessage(
  conversationId,
  durationMs,
  audioBlob,
  waveform = null,
) {
  const formData = new FormData();
  formData.append("conversation_id", String(conversationId));
  formData.append("duration_ms", durationMs);
  formData.append("audio", audioBlob, `voice_${Date.now()}.webm`);
  if (waveform) formData.append("waveform", waveform);

  // Multipart through the shared pipeline: the hand-rolled fetch duplicated
  // the auth headers and returned a raw body on failure instead of {error}.
  return requestUpload("/features/voice-messages/upload", formData);
}

export {
  sendVoiceMessage,
  uploadVoiceMessage,
};