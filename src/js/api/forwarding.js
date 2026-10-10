/**
 * @fileoverview Message forwarding methods.
 * @module api/forwarding
 */

import { request } from './core.js';

/**
 * Forward a message to another conversation.
 * @param {string|number} messageId
 * @param {string|number} targetConversationId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function forwardMessage(messageId, targetConversationId) {
  return request("POST", "/features/forward", {
    message_id: messageId,
    target_conversation_id: targetConversationId,
  });
}

export {
  forwardMessage,
  request,
};