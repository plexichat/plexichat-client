// Main entry point for shared utilities
// This file imports all modules that need to be available globally

import './api';
import './telemetry';
import './crypto';
import './state';
import './ui';
// PlexiSuite is a rarely-used view. entry-suite.js (suite.html) still
// imports it eagerly; the chat shell installs synchronous opener shims and
// fetches the launcher graph only on a suite deep link or opener call.
import './lazy-suite';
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
// The draggable ArtifactPanel modal shell (~34 KB of code plus its inlined
// stylesheet) is only opened by the artifact editors and the Suite artifact
// workspace -- both lazy chunks. Their loaders fetch the panel just before
// mounting the view, so it never rides the chat initial critical path.
import './lazy-artifact-panel';
// CodeMirror-backed artifact editors are fetched on first open; their
// dependency graph stays off the chat shell's critical path.
import './lazy-editors';

// Defer rarely-used overlay CSS until after the first paint.
import './css-deferred';
