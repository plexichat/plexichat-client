// Main entry point for shared utilities
// This file imports all modules that need to be available globally

import './api';
import './telemetry';
import './crypto';
import './state';
import './ui';
import './suite/launcher';
import './live-update';
import './websocket';
import './servers';
import './channels';
import './friends';
import './members';
import './voice';
import './notifications';
import './mentions';
import './mobile';
// Message modules are wired through their __init__ barrel so the canonical
// renderer (MessageRenderer -> MessageParser) is loaded alongside MessageUI.
// MessageUI's createMessageHTML delegates to MessageRenderer, keeping the
// message markup in exactly one place.
import './modules/messages/__init__';
import './bot-interaction';
import './messages';
import './features';
import './artifacts';
import './artifact-panel';
// CodeMirror-backed artifact editors are fetched on first open; their
// dependency graph stays off the chat shell's critical path.
import './lazy-editors';

// Defer rarely-used overlay CSS until after the first paint.
import './css-deferred';
