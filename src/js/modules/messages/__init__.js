/**
 * Message Modules Entry Point
 *
 * Imports every message module for its window.* side effects. The modules
 * attach themselves to `window` (MessageState, MessageUI, MessageScroller,
 * MessageRenderer, MessageParser, MessageReactions, MessageActions); the
 * renderer/parser modules also export their objects for module consumers.
 */

import './message-state.js';
import './message-ui.js';
import './message-scroller.js';
import './message-renderer.js';
import './message-virtual-list.js';
import './message-parser.js';
import './message-reactions.js';
import './message-actions.js';

export { MessageRenderer } from './message-renderer.js';
export { MessageParser } from './message-parser.js';
export { MessageReactions } from './message-reactions.js';
export { MessageActions } from './message-actions.js';
