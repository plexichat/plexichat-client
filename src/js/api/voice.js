/**
 * @fileoverview Voice message methods.
 * @module api/voice
 */

import { request, _getAccessToken } from './core.js';
import { state } from './state.js';

/**
 * Send a voice message (metadata only).
 * @param {string|number} conversationId
 * @param {number} durationMs
 * @param {string} filename
 * @param {string} contentType
 * @param {number} size
 * @param {string} url
 * @param {Array<number>} [waveform]
 * @returns {Promise<ApiResponse<{voice_message_id: string}>>}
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
 * @returns {Promise<ApiResponse<{voice_message_id: string, url: string}>>}
 */
async function uploadVoiceMessage(
  conversationId,
  durationMs,
  audioBlob,
  waveform = null,
) {
  const formData = new FormData();
  formData.append("conversation_id", conversationId);
  formData.append("duration_ms", durationMs);
  formData.append("audio", audioBlob, `voice_${Date.now()}.webm`);
  if (waveform) formData.append("waveform", waveform);

  const headers = { "X-Plexichat-Request": "1" };
  if (state.token) headers["Authorization"] = `Bearer ${state.token}`;
  const accessToken = _getAccessToken();
  if (accessToken) headers["X-API-Access-Token"] = accessToken;

  try {
    const response = await fetch(state.baseUrl + "/features/voice-messages/upload", {
      method: "POST",
      headers,
      body: formData,
      credentials: "include",
    });
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return { raw: text };
    }
  } catch (err) {
    return { error: { code: 0, message: err.message || "Network error" } };
  }
}

export {
  sendVoiceMessage,
  uploadVoiceMessage,
};