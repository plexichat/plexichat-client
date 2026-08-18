import { createEditor as createEditorModule, getContent as getContentModule, setContent as setContentModule, onHistoryChange as onHistoryChangeModule, onChange as onChangeModule, setLanguage as setLanguageModule, setTheme as setThemeModule, setFontSize as setFontSizeModule, setTabSize as setTabSizeModule, setWordWrap as setWordWrapModule, setLineNumbers as setLineNumbersModule, getCursorPosition as getCursorPositionModule, hasSelection as hasSelectionModule, replaceSelection as replaceSelectionModule, focus as focusModule, undo as undoModule, redo as redoModule, canUndo as canUndoModule, canRedo as canRedoModule, getView as getViewModule, applyRemoteOp as applyRemoteOpModule, applyRemoteContent as applyRemoteContentModule, setRemoteCursor as setRemoteCursorModule, clearRemoteCursor as clearRemoteCursorModule, lineChToOffset as lineChToOffsetModule, getSelectionOffset as getSelectionOffsetModule, setCursorOffset as setCursorOffsetModule, selectRanges as selectRangesModule, destroy as destroyEditorModule } from './plexiscript/editor.js';
import { runCodeSandboxed, isRunnableInBrowser } from './plexiscript/runtime.js';
import { suggestCompletions, expandSnippet } from './plexiscript/intellisense.js';
import { projectFromPayload, projectToPayload, upsertFile, removeFile } from './plexiscript/project.js';
import { createCommit, pushCommit, sanitizeCommits, renderDiffText, diffFileBetween, diffReplaceOp } from './plexiscript/vcs.js';
import { instrumentForDebug, buildDebugWorkerSource, supportsPausing } from './plexiscript/debugger.js';
import { openFileFromDisk } from './plexiscript/file-handlers.js';
import { sanitizePath, isPathTraversal, detectBinary, MAX_FILE_SIZE, MAX_FILENAME_LENGTH } from './plexiscript/security.js';
import { getStashItems, uploadStashFile, createStashDownloadTicket, redeemStashDownloadTicket } from './api/stash.js';

/**
 * Plexiscript Code Editor Artifact
 *
 * A full-featured code editor for Plexichat with syntax highlighting,
 * find/replace, multiple themes, language detection, file validation,
 * line numbers, undo/redo, and real-time collaboration via the same
 * WebSocket fabric used by the whiteboard and plexiscribe.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openPlexiscript(artifact)
 *   window.createPlexiscript(scope?)
 */

var PlexiscriptManager = (function () {
  "use strict";

  var MODAL_ID = "plexiscript-modal";
  var SNAPSHOT_INTERVAL_MS = 10000;

  function PHOSPHOR_ICON(name) {
    var icons = {
      pencil: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
      code: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
      folder: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
      download: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
      settings: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
      search: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>',
    'x': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>',
      close: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>',
      check: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
      'chevron-left': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
      'chevron-right': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
      menu: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" x2="21" y1="12" y2="12"/><line x1="3" x2="21" y1="6" y2="6"/><line x1="3" x2="21" y1="18" y2="18"/></svg>',
      sun: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" x2="12" y1="1" y2="3"/><line x1="12" x2="12" y1="21" y2="23"/><line x1="4.22" x2="5.64" y1="4.22" y2="5.64"/><line x1="18.36" x2="19.78" y1="18.36" y2="19.78"/><line x1="1" x2="3" y1="12" y2="12"/><line x1="21" x2="23" y1="12" y2="12"/><line x1="4.22" x2="5.64" y1="19.78" y2="18.36"/><line x1="18.36" x2="19.78" y1="5.64" y2="4.22"/></svg>',
      moon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
      copy: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
      trash: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
      'code-block': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
      'arrow-counter-clockwise': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20a5 5 0 0 0 5-5V5"/><path d="M3 5v5a5 5 0 0 0 5 5"/><path d="M9 12h6a4 4 0 0 1 4 4v2"/></svg>',
      'arrow-clockwise': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L21 16"/><path d="M21 21v-5h-5"/></svg>',
      'floppy-disk': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22h6a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8"/><path d="M8 17h8"/></svg>',
      save: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
      image: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
      table: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20M2 2h20v20H2z" opacity="0.3"/><rect width="18" height="18" x="3" y="3" rx="2"/><line x1="3" x2="21" y1="3" y2="21"/></svg>',
      link: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="m14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
      terminal: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>',
      bug: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a2 2 0 0 0-2 2v1a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2V4a2 2 0 0 0-2-2Z"/><path d="M12 12v3"/><path d="M8 16h8"/><path d="M8 12h8"/></svg>',
      palette: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="15.5" cy="15.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1-.648c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 1.125.652 2.098 1.596 2.712L12 12Z"/></svg>',
      expand: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 21H3v-6"/><path d="M21 3H3v6"/><circle cx="12" cy="12" r="3"/></svg>',
      compress: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v6h6"/><path d="M21 3h-6v6"/><path d="M21 21h-6v-6"/><path d="M3 21h6v-6"/></svg>',
      'download-simple': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
      'number-square-eight': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 12h6"/><path d="M9 8v8"/></svg>',
      'text-aa': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg>',
      'map-trifold': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h18a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H2V3z"/><path d="M2 18V6"/><path d="M22 18V6"/><path d="M6 18v-6"/></svg>',
      'magnifying-glass': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>',
      'arrows-left-right': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" x2="3" y1="12" y2="12"/><polyline points="6 9 3 12 6 15"/><line x1="16" x2="3" y1="12" y2="12"/><polyline points="18 9 21 12 18 15"/></svg>',
      minus: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" x2="19" y1="12" y2="12"/></svg>',
      plus: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>',
      'arrow-up': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="19" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>',
      'arrow-down': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="5" y2="19"/><polyline points="5 12 12 19 19 12"/></svg>',
      'file-code': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="16 13 12 17 8 13"/></svg>',
      code2: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
      cursor: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 0 16 6-8-6-8z"/></svg>',
      'text-align-left': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="17" x2="3" y1="10" y2="10"/><line x1="21" x2="3" y1="6" y2="6"/><line x1="21" x2="3" y1="14" y2="14"/><line x1="17" x2="3" y1="18" y2="18"/></svg>',
      database: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
      'database-search': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><circle cx="18" cy="18" r="3"/><line x1="20.5" x2="22" y1="20.5" y2="22"/></svg>',
    };
    return icons[name] || icons['code-block'] || icons.close || '';
  }


  var state = {
    artifact: null,
    artifactId: null,
    editor: null,
    textarea: null,
    gutter: null,
    readOnly: false,
    subscribed: false,
    closed: true,
    snapshotTimer: null,
    peers: new Map(),
    language: "plaintext",
    filename: "untitled.txt",
    theme: "plexidark",
    fontSize: 13,
    tabSize: 4,
    wordWrap: false,
    showLineNumbers: true,
    showMinimap: true,
    currentLine: 1,
    currentCol: 1,
    undoStack: [],
    redoStack: [],
    ignoreInput: false,
    findBarVisible: false,
    findBarEl: null,
    // Bounded persistence: only flush a snapshot when the buffer changed since
    // the last flush (replaces the old unconditional 10s full-payload save).
    dirty: false,
    // Multi-file project state, local version-control commits, and debugger
    // state (breakpoints + step controls over an instrumented sandbox run).
    files: [],
    activeFileId: null,
    commits: [],
    breakpoints: [],
    terminalVisible: false,
    terminalEl: null,
    debugWorker: null,
    debugSAB: null,
    debugState: null,
    debugRunning: false,
    debugSource: null,
    debugDepths: null,
    // Live collaboration: the last content shipped over the fabric (so each
    // local edit emits a minimal single-range op), remote presence, and the
    // throttled cursor broadcast state.
    lastEmittedContent: null,
    remotePeers: new Map(),
    presenceSentAt: 0,
    presenceTimer: null,
    minimapEl: null,
    minimapTimer: null,
    // Active snippet (tab-stop navigation after inserting a completion).
    activeSnippet: null,
  };

  var LANGUAGES = {
    python:      { extensions: [".py"],                        mime: "text/x-python" },
    javascript:  { extensions: [".js", ".mjs", ".cjs"],        mime: "text/javascript" },
    typescript:  { extensions: [".ts", ".tsx"],                mime: "text/typescript" },
    json:        { extensions: [".json"],                      mime: "application/json" },
    markdown:    { extensions: [".md", ".mdx"],                mime: "text/markdown" },
    go:          { extensions: [".go"],                        mime: "text/x-go" },
    rust:        { extensions: [".rs"],                        mime: "text/x-rust" },
    sql:         { extensions: [".sql"],                       mime: "text/x-sql" },
    html:        { extensions: [".html", ".htm"],              mime: "text/html" },
    css:         { extensions: [".css", ".scss", ".less"],     mime: "text/css" },
    cpp:         { extensions: [".cpp", ".c", ".h", ".hpp"],   mime: "text/x-c++src" },
    java:        { extensions: [".java"],                      mime: "text/x-java" },
    ruby:        { extensions: [".rb"],                        mime: "text/x-ruby" },
    php:         { extensions: [".php"],                       mime: "text/x-php" },
    bash:        { extensions: [".sh", ".bash"],               mime: "text/x-sh" },
    lua:         { extensions: [".lua"],                       mime: "text/x-lua" },
    swift:       { extensions: [".swift"],                     mime: "text/x-swift" },
    kotlin:      { extensions: [".kt"],                        mime: "text/x-kotlin" },
    scala:       { extensions: [".scala"],                     mime: "text/x-scala" },
    r:           { extensions: [".r"],                         mime: "text/x-r" },
    dart:        { extensions: [".dart"],                      mime: "text/x-dart" },
    yaml:        { extensions: [".yaml", ".yml"],              mime: "text/x-yaml" },
    toml:        { extensions: [".toml"],                      mime: "text/x-toml" },
    xml:         { extensions: [".xml"],                       mime: "text/xml" },
    csv:         { extensions: [".csv"],                       mime: "text/csv" },
    graphql:     { extensions: [".graphql"],                   mime: "text/x-graphql" },
    dockerfile:  { extensions: [".dockerfile"],                mime: "text/x-dockerfile" },
    makefile:    { extensions: [".makefile", "Makefile"],      mime: "text/x-makefile" },
    proto:       { extensions: [".proto"],                     mime: "text/x-protobuf" },
    ini:         { extensions: [".ini", ".cfg", ".conf"],      mime: "text/x-properties" },
    plaintext:   { extensions: [".txt", ".env", ".gitignore", ".editorconfig"], mime: "text/plain" },
  };

  var THEMES = {
    plexidark:      { name: "PlexiDark",      bg: "#0b0f19", fg: "#e6e6e6", accent: "#6366f1" },
    plexilight:     { name: "PlexiLight",     bg: "#f8f9fa", fg: "#1f2937", accent: "#6366f1" },
    dracula:        { name: "Dracula",        bg: "#282a36", fg: "#f8f8f2", accent: "#bd93f9" },
    nord:           { name: "Nord",           bg: "#2e3440", fg: "#d8dee9", accent: "#88c0d0" },
    monokai:        { name: "Monokai",        bg: "#272822", fg: "#f8f8f2", accent: "#a6e22e" },
    githubdark:     { name: "GitHub Dark",    bg: "#0d1117", fg: "#c9d1d9", accent: "#58a6ff" },
    githublight:    { name: "GitHub Light",   bg: "#ffffff", fg: "#24292f", accent: "#0969da" },
    onedark:        { name: "One Dark",       bg: "#282c34", fg: "#abb2bf", accent: "#61afef" },
    onelight:       { name: "One Light",      bg: "#fafafa", fg: "#383a42", accent: "#4078f2" },
    tokyonight:     { name: "Tokyo Night",    bg: "#1a1b26", fg: "#a9b1d6", accent: "#7aa2f7" },
    catppuccin:     { name: "Catppuccin",     bg: "#1e1e2e", fg: "#cdd6f4", accent: "#cba6f7" },
    ayu:            { name: "Ayu",            bg: "#0f1419", fg: "#e6e1cf", accent: "#ff7733" },
    gruvbox:        { name: "Gruvbox",        bg: "#1d2021", fg: "#ebdbb2", accent: "#fabd2f" },
    solarizeddark:  { name: "Solarized Dark", bg: "#002b36", fg: "#839496", accent: "#268bd2" },
    solarizedlight: { name: "Solarized Light",bg: "#fdf6e3", fg: "#586e75", accent: "#268bd2" },
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtmlText(text) {
    if (typeof window.escapeHtml === "function") return window.escapeHtml(text);
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function currentUserId() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    // Prefer the server's authoritative per-artifact projection when present;
    // it is computed by the exact authorization path that enforces edits.
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return artifact.my_permissions.can_edit === true;
    }
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    var myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
    var perms = me.permissions || me.server_permissions || {};
    if (typeof perms === "object" && perms["artifact.edit"]) return true;
    if (window.AppState && window.AppState.currentServer) {
      var sp = window.AppState.currentServer.permissions;
      if (sp && sp["artifact.edit"]) return true;
    }
    return false;
  }

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    var channel = window.AppState && window.AppState.currentChannel;
    var server = window.AppState && window.AppState.currentServer;
    var serverId = server && server.id
      ? server.id
      : channel && channel.server_id;
    var channelType = channel && channel.channel_type;
    var isDM =
      channelType === "dm" ||
      channelType === "group_dm" ||
      channelType === "notes" ||
      !serverId ||
      String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    var out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  function detectLanguage(filename) {
    if (!filename) return "plaintext";
    var lower = filename.toLowerCase();
    for (var lang in LANGUAGES) {
      if (Object.prototype.hasOwnProperty.call(LANGUAGES, lang)) {
        var exts = LANGUAGES[lang].extensions;
        for (var i = 0; i < exts.length; i++) {
          if (lower === exts[i] || lower.endsWith(exts[i])) {
            return lang;
          }
        }
        if (lang === "dockerfile" && (lower === "dockerfile" || lower.endsWith(".dockerfile"))) {
          return lang;
        }
        if (lang === "makefile" && (lower === "makefile" || lower.endsWith(".makefile"))) {
          return lang;
        }
      }
    }
    return "plaintext";
  }

  function updateCursorPosition() {
    if (!state.editor) return;
    var pos = getCursorPositionModule();
    state.currentLine = pos.line;
    state.currentCol = pos.ch;
    updateStatusBar();
    broadcastPresence();
  }

  function createEditor(container) {
    container.classList.add("plexiscript-container");
    container.innerHTML = "";

    // Editor main area + an optional minimap sidebar (a scaled, scrollable
    // silhouette of the document with a draggable viewport indicator).
    var main = document.createElement("div");
    main.className = "plexiscript-editor-main";
    container.appendChild(main);

    var minimap = document.createElement("div");
    minimap.className = "plexiscript-minimap";
    minimap.id = MODAL_ID + "-minimap";
    minimap.style.display = "none";
    container.appendChild(minimap);
    state.minimapEl = minimap;

    var view = createEditorModule(main, {
      language: state.language,
      theme: state.theme,
      fontSize: state.fontSize,
      tabSize: state.tabSize,
      wordWrap: state.wordWrap,
      showLineNumbers: state.showLineNumbers,
      readOnly: state.readOnly,
      content: getContentModule(),
    });
    state.editor = view;

    onHistoryChangeModule(function () {
      state.dirty = true;
      updateUndoButtons();
    });

    // Local edits (typing/paste) are diffed against the last shipped content
    // and broadcast as minimal single-range ops over the collaboration fabric.
    onChangeModule(function (newContent) {
      onLocalContentChange(newContent);
    });
    syncContentBaseline();

    applyTheme();

    if (view && view.dom) {
      view.dom.classList.add("plexiscript-editor");
      view.dom.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
          e.preventDefault();
          persistSnapshot(true);
          if (typeof window.showToast === "function") {
            window.showToast("File saved", "success");
          }
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "f") {
          e.preventDefault();
          openFindReplace(false);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "h") {
          e.preventDefault();
          openFindReplace(true);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "p") {
          e.preventDefault();
          $(MODAL_ID + "-print").click();
        }
        if (e.key === "Escape") {
          closeFindReplace();
        }
      });
      // Capture-phase Tab/Escape handling for active snippet tab-stops (runs
      // before CodeMirror's keymap so Tab does not insert spaces).
      view.dom.addEventListener("keydown", function (e) {
        if (e.key === "Tab" && state.activeSnippet) {
          e.preventDefault();
          e.stopPropagation();
          jumpToNextSnippetStop(e.shiftKey);
        } else if (e.key === "Escape" && state.activeSnippet) {
          state.activeSnippet = null;
        }
      }, true);
      view.dom.addEventListener("keyup", updateCursorPosition);
      view.dom.addEventListener("click", updateCursorPosition);
      view.dom.addEventListener("mousedown", updateCursorPosition);
      view.dom.addEventListener("scroll", updateCursorPosition);
    }

    if (view && view.scrollDOM) {
      view.scrollDOM.addEventListener("scroll", updateMinimapViewport);
    }
    renderMinimap();
    wireMinimapInteraction();

    return view;
  }

  function applyTheme() {
    var theme = THEMES[state.theme] || THEMES.plexidark;
    var view = state.editor;
    if (!view || !view.dom) return;
    view.dom.style.setProperty("--plexiscript-bg", theme.bg);
    view.dom.style.setProperty("--plexiscript-fg", theme.fg);
    view.dom.style.setProperty("--plexiscript-accent", theme.accent);
    view.dom.style.background = theme.bg;
    view.dom.style.color = theme.fg;
    setThemeModule(state.theme);
  }

  // ---- Minimap ------------------------------------------------------------

  function toggleMinimap() {
    state.showMinimap = !state.showMinimap;
    var btn = $(MODAL_ID + "-toggle-minimap");
    if (btn) btn.classList.toggle("active", state.showMinimap);
    renderMinimap();
  }

  function scheduleMinimapRefresh() {
    if (state.minimapTimer) clearTimeout(state.minimapTimer);
    state.minimapTimer = setTimeout(renderMinimap, 250);
  }

  // Sync the collaboration emit baseline with the current content and refresh
  // the minimap after any programmatic (non-typing) content change.
  function syncContentBaseline() {
    state.lastEmittedContent = getContentModule();
    state.activeSnippet = null;
    scheduleMinimapRefresh();
  }

  function renderMinimap() {
    var el = state.minimapEl;
    var view = getViewModule();
    if (!el || !view) return;
    if (!state.showMinimap) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    var code = el.querySelector(".plexiscript-minimap-code");
    var vp = el.querySelector(".plexiscript-minimap-viewport");
    if (!code) {
      code = document.createElement("pre");
      code.className = "plexiscript-minimap-code";
      el.appendChild(code);
    }
    if (!vp) {
      vp = document.createElement("div");
      vp.className = "plexiscript-minimap-viewport";
      el.appendChild(vp);
    }
    code.textContent = getContentModule();
    updateMinimapViewport();
  }

  function updateMinimapViewport() {
    var el = state.minimapEl;
    var view = getViewModule();
    if (!el || !view || !state.showMinimap) return;
    var code = el.querySelector(".plexiscript-minimap-code");
    var vp = el.querySelector(".plexiscript-minimap-viewport");
    if (!code || !vp) return;
    var scroller = view.scrollDOM;
    if (!scroller) return;
    var total = code.scrollHeight;
    if (!total) return;
    var scrollable = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    var ratioTop = scroller.scrollTop / scrollable;
    var ratioH = scroller.clientHeight / Math.max(1, scroller.scrollHeight);
    vp.style.top = Math.min(1, ratioTop) * total + "px";
    vp.style.height = Math.max(10, ratioH * total) + "px";
  }

  function wireMinimapInteraction() {
    var el = state.minimapEl;
    if (!el || el._minimapWired) return;
    el._minimapWired = true;
    var dragging = false;
    function scrollFromEvent(e) {
      var view = getViewModule();
      if (!view || !view.scrollDOM) return;
      var rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      var ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      var scroller = view.scrollDOM;
      scroller.scrollTop = ratio * (scroller.scrollHeight - scroller.clientHeight);
    }
    el.addEventListener("mousedown", function (e) {
      dragging = true;
      scrollFromEvent(e);
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (dragging) scrollFromEvent(e);
    });
    document.addEventListener("mouseup", function () {
      dragging = false;
    });
  }

  function buildToolbarHtml() {
    var langOptions = [];
    for (var lang in LANGUAGES) {
      if (Object.prototype.hasOwnProperty.call(LANGUAGES, lang)) {
        langOptions.push(
          '<option value="' + lang + '"' + (lang === state.language ? " selected" : "") + ">" + lang.charAt(0).toUpperCase() + lang.slice(1) + "</option>"
        );
      }
    }
    var themeOptions = [];
    for (var t in THEMES) {
      if (Object.prototype.hasOwnProperty.call(THEMES, t)) {
        themeOptions.push(
          '<option value="' + t + '"' + (t === state.theme ? " selected" : "") + ">" + THEMES[t].name + "</option>"
        );
      }
    }

    return (
      '<div class="plexiscript-toolbar" id="' + MODAL_ID + '-toolbar">' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-undo" title="Undo (Ctrl+Z)"><i class="ph ph-arrow-counter-clockwise"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-redo" title="Redo (Ctrl+Shift+Z)"><i class="ph ph-arrow-clockwise"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<select class="plexiscript-tb-select" id="' + MODAL_ID + '-language" title="Language">' + langOptions.join("") + '</select>' +
          '<select class="plexiscript-tb-select" id="' + MODAL_ID + '-theme" title="Theme">' + themeOptions.join("") + '</select>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-save" title="Save (Ctrl+S)"><i class="ph ph-floppy-disk"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-download" title="Download"><i class="ph ph-download-simple"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-print" title="Print (Ctrl+P)"><i class="ph ph-printer"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-lines" title="Line Numbers"><i class="ph ph-number-square-eight"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-wrap" title="Word Wrap"><i class="ph ph-text-aa"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-toggle-minimap" title="Minimap"><i class="ph ph-map-trifold"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-find" title="Find (Ctrl+F)"><i class="ph ph-magnifying-glass"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-replace" title="Replace (Ctrl+H)"><i class="ph ph-arrows-left-right"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-run" title="Run (sandboxed)"><i class="ph ph-play"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-debug" title="Debug with breakpoints"><i class="ph ph-bug"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-breakpoint" title="Toggle breakpoint (F9)"><i class="ph ph-circle-dashed"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-terminal" title="Toggle terminal"><i class="ph ph-terminal"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-new-file" title="New file"><i class="ph ph-file-plus"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-open-file" title="Open file from disk"><i class="ph ph-folder-open"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-open-stash" title="Open file from PlexiStash"><i class="ph ph-archive"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-save-stash" title="Save to PlexiStash"><i class="ph ph-cloud-arrow-up"></i></button>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-commit" title="Commit (local version control)"><i class="ph ph-git-commit"></i></button>' +
        '</div>' +
        '<div class="plexiscript-toolbar-group">' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-font-minus" title="Decrease font size"><i class="ph ph-minus"></i></button>' +
          '<span class="plexiscript-tb-label" id="' + MODAL_ID + '-font-label">' + state.fontSize + '</span>' +
          '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-font-plus" title="Increase font size"><i class="ph ph-plus"></i></button>' +
        '</div>' +
      '</div>'
    );
  }

  function wireToolbarActions() {
    $(MODAL_ID + "-undo").addEventListener("click", undo);
    $(MODAL_ID + "-redo").addEventListener("click", redo);

    $(MODAL_ID + "-language").addEventListener("change", function () {
      state.language = this.value;
      if (state.editor) {
        setLanguageModule(state.language);
        updateStatusBar();
      }
    });

    $(MODAL_ID + "-theme").addEventListener("change", function () {
      state.theme = this.value;
      applyTheme();
    });

    $(MODAL_ID + "-save").addEventListener("click", function () {
      persistSnapshot();
      if (typeof window.showToast === "function") {
        window.showToast("File saved", "success");
      }
    });

    $(MODAL_ID + "-download").addEventListener("click", downloadFile);

    $(MODAL_ID + "-print").addEventListener("click", function () {
      if (!state.editor) return;
      var content = getContentModule();
      var win = window.open("", "_blank");
      if (!win) return;
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(state.filename || "Code") + "</title>");
      win.document.write("<style>body{font-family:'Fira Code',Consolas,monospace;font-size:" + state.fontSize + "px;line-height:1.5;padding:20px;white-space:pre-wrap}pre{background:#1e1e2e;color:#d4d4d4;padding:16px;border-radius:6px;overflow-x:auto}@media print{body{color:#000;background:#fff}}</style>");
      win.document.write("</head><body><pre>" + escapeHtmlText(content) + "</pre></body></html>");
      win.document.close();
      win.focus();
      win.print();
    });

    $(MODAL_ID + "-toggle-lines").addEventListener("click", function () {
      state.showLineNumbers = !state.showLineNumbers;
      this.classList.toggle("active", state.showLineNumbers);
      if (state.editor) {
        setLineNumbersModule(state.showLineNumbers);
      }
    });
    var linesBtn = $(MODAL_ID + "-toggle-lines");
    linesBtn.classList.toggle("active", state.showLineNumbers);

    $(MODAL_ID + "-toggle-wrap").addEventListener("click", function () {
      state.wordWrap = !state.wordWrap;
      this.classList.toggle("active", state.wordWrap);
      if (state.editor) {
        setWordWrapModule(state.wordWrap);
      }
    });
    var wrapBtn = $(MODAL_ID + "-toggle-wrap");
    wrapBtn.classList.toggle("active", state.wordWrap);

    $(MODAL_ID + "-toggle-minimap").addEventListener("click", function () {
      toggleMinimap();
    });
    var minimapBtn = $(MODAL_ID + "-toggle-minimap");
    minimapBtn.classList.toggle("active", state.showMinimap);

    $(MODAL_ID + "-find").addEventListener("click", function () {
      openFindReplace(false);
    });

    $(MODAL_ID + "-replace").addEventListener("click", function () {
      openFindReplace(true);
    });

    $(MODAL_ID + "-run").addEventListener("click", runCode);
    $(MODAL_ID + "-terminal").addEventListener("click", toggleTerminal);
    var clearTerminalBtn = $(MODAL_ID + "-terminal-clear");
    if (clearTerminalBtn) clearTerminalBtn.addEventListener("click", clearTerminal);

    $(MODAL_ID + "-font-minus").addEventListener("click", function () {
      state.fontSize = Math.max(8, state.fontSize - 1);
      if (state.editor) setFontSizeModule(state.fontSize);
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });

    $(MODAL_ID + "-font-plus").addEventListener("click", function () {
      state.fontSize = Math.min(40, state.fontSize + 1);
      if (state.editor) setFontSizeModule(state.fontSize);
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });

    // IntelliSense: Ctrl+Space shows completions for the current language.
    var view = state.editor && state.editor.dom ? state.editor.dom : null;
    if (view) {
      view.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === " ") {
          e.preventDefault();
          showCompletions();
        }
        if (e.key === "F9") {
          e.preventDefault();
          toggleBreakpointAtCursor();
        }
      });
    }

    // Multi-file project + local version control + debugger.
    var newFileBtn = $(MODAL_ID + "-new-file");
    if (newFileBtn) newFileBtn.addEventListener("click", addNewFile);
    var openFileBtn = $(MODAL_ID + "-open-file");
    if (openFileBtn) openFileBtn.addEventListener("click", openFileFromDiskAction);
    var openStashBtn = $(MODAL_ID + "-open-stash");
    if (openStashBtn) openStashBtn.addEventListener("click", openFromStash);
    var saveStashBtn = $(MODAL_ID + "-save-stash");
    if (saveStashBtn) saveStashBtn.addEventListener("click", saveToStash);
    var commitBtn = $(MODAL_ID + "-commit");
    if (commitBtn) commitBtn.addEventListener("click", openCommitPanel);
    var debugBtn = $(MODAL_ID + "-debug");
    if (debugBtn) debugBtn.addEventListener("click", runDebug);
    var breakpointBtn = $(MODAL_ID + "-breakpoint");
    if (breakpointBtn) breakpointBtn.addEventListener("click", toggleBreakpointAtCursor);
    var termInput = $(MODAL_ID + "-terminal-input");
    if (termInput) termInput.addEventListener("keydown", onTerminalInputKeydown);

    // Render the file tabs and restore any prior project/commit state.
    renderFileTabs();
    renderBreakpointMarks();
  }

  // ---- Run / terminal / IntelliSense ------------------------------------

  function terminalOut() {
    return $(MODAL_ID + "-terminal-out");
  }

  function appendTerminalLine(text, kind) {
    var out = terminalOut();
    if (!out) return;
    var line = document.createElement("div");
    line.className = "plexiscript-terminal-line" + (kind ? " " + kind : "");
    line.textContent = text;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
  }

  function toggleTerminal() {
    var term = $(MODAL_ID + "-terminal");
    if (term) term.classList.toggle("hidden");
  }

  function clearTerminal() {
    var out = terminalOut();
    if (out) out.innerHTML = "";
  }

  function runCode() {
    if (!state.editor) return;
    var source = getContentModule();
    var term = $(MODAL_ID + "-terminal");
    if (term) term.classList.remove("hidden");
    clearTerminal();
    if (!isRunnableInBrowser(state.language)) {
      appendTerminalLine("In-browser execution supports JavaScript, TypeScript, and JSON only. " + state.language + " cannot run in the sandbox.", "error");
      return;
    }
    appendTerminalLine("$ run " + state.filename, "cmd");
    runCodeSandboxed(source, {
      onEvent: function (ev) {
        if (!ev || ev.type === "done") return;
        appendTerminalLine(ev.message || "", ev.type === "error" ? "error" : "log");
      },
    }).then(function () {
      appendTerminalLine("$ exit", "cmd");
    });
  }

  function showCompletions() {
    if (!state.editor || !state.editor.dom) return;
    var pos = getCursorPositionModule();
    var content = getContentModule();
    var lines = content.split("\n");
    var lineText = lines[pos && pos.line != null ? pos.line : 0] || "";
    var col = pos && pos.ch != null ? pos.ch : lineText.length;
    var before = lineText.slice(0, col);
    var match = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
    var prefix = match ? match[1] : "";
    var suggestions = suggestCompletions(state.language, prefix, 20);
    if (!suggestions.length) return;
    closeCompletions();
    var popup = document.createElement("div");
    popup.id = "plexiscript-completions";
    popup.className = "plexiscript-completions";
    suggestions.forEach(function (s) {
      var item = document.createElement("div");
      item.className = "plexiscript-completion-item";
      item.textContent = s.label;
      item.addEventListener("mousedown", function (e) {
        e.preventDefault();
        insertCompletion(prefix, s.insert || s.label);
      });
      popup.appendChild(item);
    });
    var rect = state.editor.dom.getBoundingClientRect();
    popup.style.left = rect.left + "px";
    popup.style.top = (rect.top + 20) + "px";
    document.body.appendChild(popup);
    setTimeout(function () {
      document.addEventListener("mousedown", onCompletionsOutside, true);
      document.addEventListener("keydown", onCompletionsKeydown, true);
    }, 0);
  }

  function insertCompletion(prefix, text) {
    closeCompletions();
    var content = getContentModule();
    var selFrom = getSelectionOffsetModule();
    var prefixStart = Math.max(0, selFrom - (prefix ? prefix.length : 0));
    var expanded = expandSnippet(text);
    var newContent = content.slice(0, prefixStart) + expanded.text + content.slice(selFrom);
    setContentModule(newContent);
    onLocalContentChange(newContent);

    // Activate tab-stop navigation. Stops are stored as absolute offsets and
    // shifted as the user types so Tab keeps landing on the right placeholder.
    state.activeSnippet = {
      stops: expanded.stops.map(function (s) {
        return {
          ranges: s.ranges.map(function (r) {
            return { from: prefixStart + r.start, to: prefixStart + r.end };
          }),
        };
      }),
      final: expanded.final != null ? prefixStart + expanded.final : null,
      current: 0,
    };
    if (state.activeSnippet.stops.length) {
      var first = state.activeSnippet.stops[0];
      selectRangesModule(first.ranges);
    } else if (state.activeSnippet.final != null) {
      setCursorOffsetModule(state.activeSnippet.final);
    } else {
      setCursorOffsetModule(prefixStart + expanded.text.length);
    }
    focusModule();
  }

  function adjustActiveSnippet(op) {
    var s = state.activeSnippet;
    if (!s) return;
    var delta = op.text.length - op.length;
    var editEnd = op.index + op.length;
    s.stops.forEach(function (st) {
      st.ranges.forEach(function (r) {
        if (r.from >= editEnd) {
          r.from += delta;
          r.to += delta;
        }
      });
    });
    if (s.final != null && s.final >= editEnd) s.final += delta;
  }

  function jumpToNextSnippetStop(backward) {
    var s = state.activeSnippet;
    if (!s) return false;
    s.current = backward ? Math.max(0, s.current - 1) : s.current + 1;
    if (s.current >= s.stops.length) {
      var finalPos = s.final != null ? s.final : (s.stops.length ? s.stops[s.stops.length - 1].ranges[0].to : 0);
      setCursorOffsetModule(finalPos);
      state.activeSnippet = null;
      return true;
    }
    var st = s.stops[s.current];
    selectRangesModule(st.ranges);
    return true;
  }

  function onCompletionsOutside(e) {
    var popup = document.getElementById("plexiscript-completions");
    if (popup && !popup.contains(e.target)) closeCompletions();
  }

  function onCompletionsKeydown(e) {
    if (e.key === "Escape") {
      closeCompletions();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var popup = document.getElementById("plexiscript-completions");
      if (!popup) return;
      e.preventDefault();
      var items = popup.querySelectorAll(".plexiscript-completion-item");
      var active = popup.querySelector(".active");
      var idx = active ? Array.prototype.indexOf.call(items, active) : -1;
      var delta = e.key === "ArrowDown" ? 1 : -1;
      var next = (idx + delta + items.length) % items.length;
      items.forEach(function (it) { it.classList.remove("active"); });
      if (items[next]) items[next].classList.add("active");
    }
  }  function closeCompletions() {
    var popup = document.getElementById("plexiscript-completions");
    if (popup) popup.remove();
    document.removeEventListener("mousedown", onCompletionsOutside, true);
    document.removeEventListener("keydown", onCompletionsKeydown, true);
  }

  // ---- Multi-file project ------------------------------------------------

  function currentActiveFile() {
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === state.activeFileId) return state.files[i];
    }
    return state.files.length ? state.files[0] : null;
  }

  function flushActiveFileContent() {
    var file = currentActiveFile();
    if (file) file.content = getContentModule();
  }

  function renderFileTabs() {
    var tabs = $(MODAL_ID + "-file-tabs");
    if (!tabs) return;
    tabs.innerHTML = "";
    for (var i = 0; i < state.files.length; i++) {
      (function (file) {
        var tab = document.createElement("div");
        tab.className = "plexiscript-file-tab" + (file.id === state.activeFileId ? " active" : "");
        tab.title = file.name + " (double-click to rename)";
        tab.draggable = true;
        var label = document.createElement("span");
        label.className = "plexiscript-file-tab-label";
        label.textContent = file.name;
        label.addEventListener("click", function () { switchActiveFile(file.id); });
        label.addEventListener("dblclick", function () { renameFile(file.id); });
        var close = document.createElement("button");
        close.type = "button";
        close.className = "plexiscript-file-tab-close";
        close.setAttribute("aria-label", "Close " + file.name);
        close.textContent = "\u00d7";
        close.addEventListener("click", function () { deleteFile(file.id); });
        tab.addEventListener("dragstart", function (e) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", file.id);
          tab.classList.add("dragging");
        });
        tab.addEventListener("dragend", function () {
          tab.classList.remove("dragging");
        });
        tab.addEventListener("dragover", function (e) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        });
        tab.addEventListener("drop", function (e) {
          e.preventDefault();
          var fromId = e.dataTransfer.getData("text/plain");
          if (fromId && fromId !== file.id) reorderFiles(fromId, file.id);
        });
        tab.appendChild(label);
        tab.appendChild(close);
        tabs.appendChild(tab);
      })(state.files[i]);
    }
  }

  function renameFile(id) {
    var file = state.files.find(function (f) { return f.id === id; });
    if (!file) return;
    var raw = window.prompt("Rename file:", file.name);
    if (raw == null || raw === file.name) return;
    if (isPathTraversal(raw) || raw.length > MAX_FILENAME_LENGTH) {
      if (typeof window.showToast === "function") window.showToast("Invalid file name: no path separators or '..', max " + MAX_FILENAME_LENGTH + " characters.", "error");
      return;
    }
    var name = sanitizePath(raw);
    if (!name) return;
    var result = upsertFile(state.files, { id: id, name: name });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      return;
    }
    state.files = result.files;
    if (id === state.activeFileId) {
      state.filename = name;
      state.language = detectLanguage(name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateStatusBar();
    state.dirty = true;
  }

  function reorderFiles(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    var fromIdx = state.files.findIndex(function (f) { return f.id === fromId; });
    var toIdx = state.files.findIndex(function (f) { return f.id === toId; });
    if (fromIdx === -1 || toIdx === -1) return;
    var moved = state.files.splice(fromIdx, 1)[0];
    state.files.splice(toIdx, 0, moved);
    renderFileTabs();
    state.dirty = true;
  }

  function switchActiveFile(id) {
    if (!id || id === state.activeFileId) return;
    flushActiveFileContent();
    state.activeFileId = id;
    var file = currentActiveFile();
    if (file) {
      setContentModule(file.content || "");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
  }

  function addNewFile() {
    var raw = window.prompt("New file name:", "file-" + (state.files.length + 1) + ".js");
    if (raw == null) return;
    if (isPathTraversal(raw) || raw.length > MAX_FILENAME_LENGTH) {
      if (typeof window.showToast === "function") window.showToast("Invalid file name: no path separators or '..', max " + MAX_FILENAME_LENGTH + " characters.", "error");
      return;
    }
    var name = sanitizePath(raw);
    if (!name) name = "file-" + (state.files.length + 1) + ".txt";
    var result = upsertFile(state.files, { name: name, content: "" });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      return;
    }
    flushActiveFileContent();
    state.files = result.files;
    state.activeFileId = result.id;
    var file = currentActiveFile();
    if (file) {
      setContentModule("");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
  }

  function openFileFromDiskAction() {
    openFileFromDisk().then(function (file) {
      if (!file) return;
      if (file.size != null && file.size > MAX_FILE_SIZE) {
        if (typeof window.showToast === "function") window.showToast("File exceeds the " + (MAX_FILE_SIZE / 1024 / 1024) + "MB limit.", "error");
        return;
      }
      if (detectBinary(file.content)) {
        if (typeof window.showToast === "function") window.showToast("Binary files cannot be opened in the editor.", "error");
        return;
      }
      var name = sanitizePath(file.name) || "imported.txt";
      var result = upsertFile(state.files, { name: name, content: file.content || "" });
      if (result.error) {
        if (typeof window.showToast === "function") window.showToast(result.error, "error");
        return;
      }
      flushActiveFileContent();
      state.files = result.files;
      state.activeFileId = result.id;
      var opened = currentActiveFile();
      if (opened) {
        setContentModule(opened.content || "");
        syncContentBaseline();
        state.filename = opened.name;
        state.language = detectLanguage(opened.name);
        setLanguageModule(state.language);
        var langSelect = $(MODAL_ID + "-language");
        if (langSelect) langSelect.value = state.language;
      }
      renderFileTabs();
      updateCursorPosition();
      updateStatusBar();
      state.dirty = true;
      if (typeof window.showToast === "function") window.showToast("Opened " + name, "success");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not open file: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function utf8ToBase64(str) {
    var bytes = new TextEncoder().encode(String(str == null ? "" : str));
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    var bin = atob(String(b64 || ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function insertFileIntoProject(name, content, sourceLabel) {
    var result = upsertFile(state.files, { name: name, content: content || "" });
    if (result.error) {
      if (typeof window.showToast === "function") window.showToast(result.error, "error");
      return;
    }
    flushActiveFileContent();
    state.files = result.files;
    state.activeFileId = result.id;
    var file = currentActiveFile();
    if (file) {
      setContentModule(file.content || "");
      syncContentBaseline();
      state.filename = file.name;
      state.language = detectLanguage(file.name);
      setLanguageModule(state.language);
      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    if (typeof window.showToast === "function") window.showToast(sourceLabel + ": " + name, "success");
  }

  function saveToStash() {
    if (!state.editor) return;
    var content = getContentModule();
    var filename = state.filename || "untitled.txt";
    uploadStashFile({
      title: filename,
      filename: filename,
      content: utf8ToBase64(content),
      content_type: "text/plain",
      scope: "personal",
    }).then(function (res) {
      if (res && res.error) {
        if (typeof window.showToast === "function") window.showToast("Could not save to Stash: " + (res.error.message || "request failed"), "error");
        return;
      }
      if (typeof window.showToast === "function") window.showToast("Saved " + filename + " to PlexiStash", "success");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not save to Stash: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function openFromStash() {
    getStashItems({ limit: 50 }).then(function (res) {
      if (res && res.error) {
        if (typeof window.showToast === "function") window.showToast("Could not list Stash items: " + (res.error.message || "request failed"), "error");
        return;
      }
      var items = Array.isArray(res && res.items) ? res.items : [];
      items = items.filter(function (it) { return it && it.item_type === "file" && it.media_object_id; });
      if (!items.length) {
        if (typeof window.showToast === "function") window.showToast("No Stash files to open.", "info");
        return;
      }
      openStashPicker(items);
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not list Stash items: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function openStashPicker(items) {
    closeStashPicker();
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay plexiscript-stash-picker";
    panel.id = "plexiscript-stash-picker";
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = "<span>Open from PlexiStash</span>";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", closeStashPicker);
    head.appendChild(closeBtn);
    panel.appendChild(head);
    var list = document.createElement("div");
    list.className = "plexiscript-stash-list";
    items.forEach(function (it) {
      var meta = it.metadata && typeof it.metadata === "object" ? it.metadata : {};
      var row = document.createElement("button");
      row.type = "button";
      row.className = "plexiscript-stash-row";
      var title = document.createElement("span");
      title.className = "plexiscript-stash-row-title";
      title.textContent = it.title || "Untitled";
      var sub = document.createElement("span");
      sub.className = "plexiscript-stash-row-sub";
      sub.textContent = meta.content_type || "file";
      row.appendChild(title);
      row.appendChild(sub);
      row.addEventListener("click", function () { fetchStashFile(it); });
      list.appendChild(row);
    });
    panel.appendChild(list);
    document.body.appendChild(panel);
  }

  function closeStashPicker() {
    var panel = document.getElementById("plexiscript-stash-picker");
    if (panel) panel.remove();
  }

  function fetchStashFile(item) {
    closeStashPicker();
    createStashDownloadTicket(item.id).then(function (res) {
      if (res && res.error) throw new Error(res.error.message || "could not create download ticket");
      var ticket = res.ticket || (res.data && res.data.ticket);
      return redeemStashDownloadTicket(ticket);
    }).then(function (redeemed) {
      if (redeemed && redeemed.error) throw new Error(redeemed.error.message || "download denied");
      var mediaUrl = redeemed.media_url || (redeemed.data && redeemed.data.media_url);
      if (!mediaUrl) throw new Error("no downloadable content");
      return fetch(mediaUrl).then(function (r) { return r.text(); });
    }).then(function (text) {
      insertFileIntoProject(item.title || "stash.txt", text, "Opened from Stash");
    }).catch(function (err) {
      if (typeof window.showToast === "function") window.showToast("Could not open from Stash: " + (err && err.message ? err.message : "unknown"), "error");
    });
  }

  function deleteFile(id) {
    if (state.files.length <= 1) {
      if (typeof window.showToast === "function") window.showToast("A project needs at least one file.", "warning");
      return;
    }
    var result = removeFile(state.files, id);
    state.files = result.files;
    if (id === state.activeFileId) {
      state.activeFileId = result.activeId;
      var file = currentActiveFile();
      if (file) {
        setContentModule(file.content || "");
        syncContentBaseline();
        state.filename = file.name;
        state.language = detectLanguage(file.name);
        setLanguageModule(state.language);
        var langSelect = $(MODAL_ID + "-language");
        if (langSelect) langSelect.value = state.language;
      }
    }
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
  }

  // ---- Local version control --------------------------------------------

  function makeOverlayPanel(className) {
    var existing = document.querySelector("." + className);
    if (existing) existing.remove();
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay " + className;
    document.body.appendChild(panel);
    return panel;
  }

  function openCommitPanel() {
    var panel = makeOverlayPanel("plexiscript-commit-panel");
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = "<strong>Local version control</strong>";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { panel.remove(); });
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var form = document.createElement("div");
    form.className = "plexiscript-commit-form";
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Commit message";
    input.setAttribute("aria-label", "Commit message");
    var commitBtn = document.createElement("button");
    commitBtn.type = "button";
    commitBtn.className = "btn btn-primary btn-sm";
    commitBtn.textContent = "Commit";
    commitBtn.addEventListener("click", function () {
      commitCurrentState(input.value);
      renderCommitList(panel);
      input.value = "";
    });
    form.appendChild(input);
    form.appendChild(commitBtn);
    panel.appendChild(form);

    var list = document.createElement("div");
    list.className = "plexiscript-commit-list";
    panel.appendChild(list);
    renderCommitList(panel);
  }

  function commitCurrentState(message) {
    flushActiveFileContent();
    var commit = createCommit(message || "Snapshot", state.files);
    state.commits = pushCommit(state.commits, commit);
    state.dirty = true;
    persistSnapshot(true);
    if (typeof window.showToast === "function") {
      window.showToast("Committed " + state.files.length + " file(s)", "success");
    }
  }

  function renderCommitList(panel) {
    var list = panel.querySelector(".plexiscript-commit-list");
    if (!list) return;
    list.innerHTML = "";
    if (!state.commits.length) {
      var empty = document.createElement("p");
      empty.className = "plexiscript-overlay-empty";
      empty.textContent = "No commits yet. Make a commit to snapshot this project.";
      list.appendChild(empty);
      return;
    }
    for (var i = 0; i < state.commits.length; i++) {
      (function (commit) {
        var row = document.createElement("div");
        row.className = "plexiscript-commit-row";
        var meta = document.createElement("div");
        meta.className = "plexiscript-commit-meta";
        var when = new Date(Number(commit.timestamp) || Date.now());
        var message = document.createElement("strong");
        message.textContent = commit.message || "Commit";
        var stamp = document.createElement("span");
        stamp.textContent = when.toLocaleString();
        meta.appendChild(message);
        meta.appendChild(stamp);
        row.appendChild(meta);
        var diffBtn = document.createElement("button");
        diffBtn.type = "button";
        diffBtn.className = "btn btn-secondary btn-sm";
        diffBtn.textContent = "Diff";
        diffBtn.addEventListener("click", function () { viewCommitDiff(commit); });
        row.appendChild(diffBtn);
        var restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn btn-secondary btn-sm";
        restoreBtn.textContent = "Restore";
        restoreBtn.addEventListener("click", function () { restoreCommit(commit); panel.remove(); });
        row.appendChild(restoreBtn);
        list.appendChild(row);
      })(state.commits[i]);
    }
  }

  function viewCommitDiff(commit) {
    flushActiveFileContent();
    var active = currentActiveFile();
    var name = active ? active.name : null;
    var ops = diffFileBetween(commit.files || [], state.files, name);
    var panel = makeOverlayPanel("plexiscript-diff-panel");
    var head = document.createElement("div");
    head.className = "plexiscript-overlay-head";
    head.innerHTML = "<strong>Diff: " + escapeHtmlText(name || "") + "</strong>";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", function () { panel.remove(); });
    head.appendChild(closeBtn);
    panel.appendChild(head);
    var pre = document.createElement("pre");
    pre.className = "plexiscript-diff-view";
    pre.textContent = renderDiffText(ops);
    panel.appendChild(pre);
  }

  function restoreCommit(commit) {
    if (!window.confirm("Restore this commit? Current files will be replaced.")) return;
    var files = sanitizeCommits([commit])[0];
    var restored = (files && files.files ? files.files : []).map(function (f) {
      return { id: "f" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), name: f.name, content: f.content };
    });
    if (!restored.length) {
      if (typeof window.showToast === "function") window.showToast("Commit has no files to restore.", "warning");
      return;
    }
    state.files = restored;
    state.activeFileId = restored[0].id;
    var file = restored[0];
    setContentModule(file.content || "");
    syncContentBaseline();
    state.filename = file.name;
    state.language = detectLanguage(file.name);
    setLanguageModule(state.language);
    var langSelect = $(MODAL_ID + "-language");
    if (langSelect) langSelect.value = state.language;
    renderFileTabs();
    updateCursorPosition();
    updateStatusBar();
    state.dirty = true;
    if (typeof window.showToast === "function") window.showToast("Restored commit", "success");
  }

  // ---- Debugger ----------------------------------------------------------

  function toggleBreakpointAtCursor() {
    if (!state.editor) return;
    var pos = getCursorPositionModule();
    var line = (pos && pos.line != null ? pos.line : 0) + 1;
    var idx = state.breakpoints.indexOf(line);
    var added = idx === -1;
    if (added) state.breakpoints.push(line);
    else state.breakpoints.splice(idx, 1);
    renderBreakpointMarks();
    if (typeof window.showToast === "function") {
      window.showToast(added ? "Breakpoint set at line " + line : "Breakpoint cleared at line " + line, "info");
    }
  }

  function renderBreakpointMarks() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var chip = statusEl.querySelector(".breakpoint-chip");
    if (state.breakpoints.length) {
      if (!chip) {
        chip = document.createElement("span");
        chip.className = "breakpoint-chip";
        statusEl.appendChild(chip);
      }
      chip.textContent = state.breakpoints.length + " breakpoint" + (state.breakpoints.length === 1 ? "" : "s");
    } else if (chip) {
      chip.remove();
    }
  }

  function runDebug() {
    if (state.debugRunning) return;
    if (!state.editor) return;
    if (!isRunnableInBrowser(state.language)) {
      if (typeof window.showToast === "function") {
        window.showToast("Debugging supports JavaScript, TypeScript, and JSON only.", "warning");
      }
      return;
    }
    if (typeof Worker === "undefined") {
      if (typeof window.showToast === "function") window.showToast("Web Workers are unavailable in this environment.", "error");
      return;
    }
    var source = getContentModule();
    var prepared = instrumentForDebug(source);
    var instrumented = prepared.instrumented;
    var worker;
    try {
      var blob = new Blob([buildDebugWorkerSource()], { type: "application/javascript" });
      var url = URL.createObjectURL(blob);
      worker = new Worker(url);
      URL.revokeObjectURL(url);
    } catch (e) {
      if (typeof window.showToast === "function") window.showToast("Could not start debug worker: " + (e && e.message), "error");
      return;
    }
    var sab = null;
    var ctrl = null;
    if (supportsPausing()) {
      try {
        // Control block: [0] paused flag, [1] step mode, [2] step depth.
        sab = new SharedArrayBuffer(12);
        ctrl = new Int32Array(sab);
        Atomics.store(ctrl, 0, 0);
        Atomics.store(ctrl, 1, 0);
        Atomics.store(ctrl, 2, 0);
      } catch {
        sab = null;
        ctrl = null;
      }
    }
    state.debugWorker = worker;
    state.debugSAB = ctrl;
    state.debugState = { paused: false, line: 0, depth: 0, mode: 0, stack: [], vars: {} };
    state.debugRunning = true;
    state.debugSource = source;
    state.debugDepths = prepared.depths;
    var term = $(MODAL_ID + "-terminal");
    if (term) term.classList.remove("hidden");
    clearTerminal();
    appendTerminalLine("$ debug " + state.filename, "cmd");
    openDebugOverlay();
    worker.onmessage = function (ev) {
      var data = ev && ev.data ? ev.data : {};
      if (data.type === "line") {
        if (state.debugState) state.debugState.line = Number(data.message) || 0;
      } else if (data.type === "paused") {
        if (state.debugState) {
          state.debugState.paused = true;
          state.debugState.line = Number(data.message) || 0;
          state.debugState.depth = data.depth != null ? data.depth : state.debugState.depth;
          state.debugState.stack = Array.isArray(data.stack) ? data.stack : [];
          state.debugState.vars = data.vars || {};
        }
        appendTerminalLine("Paused at line " + data.message, "warn");
        updateDebugOverlay();
      } else if (data.type === "log") {
        appendTerminalLine(data.message || "", "log");
      } else if (data.type === "error") {
        appendTerminalLine(data.message || "", "error");
      } else if (data.type === "done") {
        if (state.debugState) state.debugState.paused = false;
        appendTerminalLine("$ exit", "cmd");
        cleanupDebugWorker();
      }
    };
    worker.onerror = function (ev) {
      appendTerminalLine("Debugger error: " + (ev && ev.message ? ev.message : "unknown"), "error");
      cleanupDebugWorker();
    };
    worker.postMessage({ sab: sab, instrumented: instrumented, breakpoints: state.breakpoints });
    updateDebugOverlay();
  }

  function signalDebugResume(mode, depth) {
    if (!state.debugSAB) return;
    try {
      Atomics.store(state.debugSAB, 1, mode);
      Atomics.store(state.debugSAB, 2, depth);
      Atomics.store(state.debugSAB, 0, 0);
      Atomics.notify(state.debugSAB, 0);
    } catch {
      // Pausing may be unsupported (no cross-origin isolation); ignore.
    }
  }

  function resumeDebug() {
    if (!state.debugSAB || !state.debugState || !state.debugState.paused) return;
    signalDebugResume(0, 0);
    state.debugState.paused = false;
    state.debugState.mode = 0;
    appendTerminalLine("Resumed", "cmd");
    updateDebugOverlay();
  }

  function stepDebug(mode) {
    if (!state.debugSAB || !state.debugState || !state.debugState.paused) return;
    var depth = state.debugState.depth != null ? state.debugState.depth : 0;
    signalDebugResume(mode, depth);
    state.debugState.paused = false;
    state.debugState.mode = mode;
    appendTerminalLine(mode === 1 ? "Step into" : mode === 2 ? "Step over" : "Step out", "cmd");
    updateDebugOverlay();
  }

  function stepIntoDebug() { stepDebug(1); }
  function stepOverDebug() { stepDebug(2); }
  function stepOutDebug() { stepDebug(3); }

  function stopDebug() {
    if (state.debugSAB && state.debugState && state.debugState.paused) {
      try {
        Atomics.store(state.debugSAB, 0, 0);
        Atomics.notify(state.debugSAB, 0);
      } catch {}
    }
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
    }
    appendTerminalLine("Debugger stopped", "cmd");
    cleanupDebugWorker();
  }

  function cleanupDebugWorker() {
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
    }
    state.debugWorker = null;
    state.debugSAB = null;
    state.debugState = null;
    state.debugRunning = false;
    state.debugSource = null;
    state.debugDepths = null;
    closeDebugOverlay();
  }

  function openDebugOverlay() {
    closeDebugOverlay();
    var panel = document.createElement("div");
    panel.className = "plexiscript-overlay plexiscript-debug-overlay";
    panel.id = "plexiscript-debug-overlay";

    var header = document.createElement("div");
    header.className = "plexiscript-debug-header";
    var title = document.createElement("strong");
    title.textContent = "Debugging";
    header.appendChild(title);
    panel.appendChild(header);

    var controls = document.createElement("div");
    controls.className = "plexiscript-debug-controls";
    function addControl(label, cls, handler) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + cls;
      b.textContent = label;
      b.addEventListener("click", handler);
      controls.appendChild(b);
      return b;
    }
    addControl("Step into", "btn-secondary plexiscript-debug-step", stepIntoDebug);
    addControl("Step over", "btn-secondary plexiscript-debug-step", stepOverDebug);
    addControl("Step out", "btn-secondary plexiscript-debug-step", stepOutDebug);
    addControl("Resume", "btn-primary plexiscript-debug-resume", resumeDebug);
    addControl("Stop", "btn-secondary", stopDebug);
    panel.appendChild(controls);

    var grid = document.createElement("div");
    grid.className = "plexiscript-debug-grid";
    grid.innerHTML =
      '<div class="plexiscript-debug-col"><h4>Breakpoints</h4><div class="plexiscript-debug-bps"></div></div>' +
      '<div class="plexiscript-debug-col"><h4>Call stack</h4><div class="plexiscript-debug-stack"></div></div>' +
      '<div class="plexiscript-debug-col"><h4>Locals</h4><div class="plexiscript-debug-vars"></div></div>' +
      '<div class="plexiscript-debug-col plexiscript-debug-source"><h4>Source</h4><pre class="plexiscript-debug-code"></pre></div>';
    panel.appendChild(grid);

    document.body.appendChild(panel);
    updateDebugOverlay();
  }

  function renderDebugBreakpoints(panel) {
    var box = panel.querySelector(".plexiscript-debug-bps");
    if (!box) return;
    box.innerHTML = "";
    var bps = (state.breakpoints || []).slice().sort(function (a, b) { return a - b; });
    if (!bps.length) {
      box.textContent = "None";
      return;
    }
    bps.forEach(function (line) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-bp";
      var label = document.createElement("span");
      label.textContent = "line " + line;
      var x = document.createElement("button");
      x.type = "button";
      x.className = "plexiscript-debug-bp-x";
      x.textContent = "×";
      x.title = "Remove breakpoint";
      x.addEventListener("click", function () {
        var idx = state.breakpoints.indexOf(line);
        if (idx !== -1) state.breakpoints.splice(idx, 1);
        renderBreakpointMarks();
        updateDebugOverlay();
      });
      item.appendChild(label);
      item.appendChild(x);
      box.appendChild(item);
    });
  }

  function renderDebugStack(panel) {
    var box = panel.querySelector(".plexiscript-debug-stack");
    if (!box) return;
    box.innerHTML = "";
    var stack = state.debugState && state.debugState.stack ? state.debugState.stack : [];
    if (!stack.length) {
      box.textContent = state.debugState && state.debugState.paused ? "(top level)" : "";
      return;
    }
    stack.slice().reverse().forEach(function (f) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-frame";
      item.textContent = (f.name || "(anonymous)") + "() : line " + f.line;
      box.appendChild(item);
    });
  }

  function renderDebugVars(panel) {
    var box = panel.querySelector(".plexiscript-debug-vars");
    if (!box) return;
    box.innerHTML = "";
    var vars = state.debugState && state.debugState.vars ? state.debugState.vars : {};
    var keys = Object.keys(vars);
    if (!keys.length) {
      box.textContent = state.debugState && state.debugState.paused ? "(no locals observed)" : "";
      return;
    }
    keys.forEach(function (k) {
      var item = document.createElement("div");
      item.className = "plexiscript-debug-var";
      var name = document.createElement("span");
      name.className = "plexiscript-debug-var-name";
      name.textContent = k;
      var val = document.createElement("span");
      val.className = "plexiscript-debug-var-val";
      val.textContent = vars[k];
      item.appendChild(name);
      item.appendChild(val);
      box.appendChild(item);
    });
  }

  function renderDebugSource(panel) {
    var pre = panel.querySelector(".plexiscript-debug-code");
    if (!pre) return;
    var line = state.debugState && state.debugState.line;
    var src = state.debugSource;
    if (line == null || !src) {
      pre.textContent = "";
      return;
    }
    var lines = src.split("\n");
    var start = Math.max(1, line - 4);
    var end = Math.min(lines.length, line + 4);
    var out = [];
    for (var i = start; i <= end; i++) {
      out.push((i === line ? "▶ " : "  ") + String(i).padStart(3, " ") + " | " + (lines[i - 1] || ""));
    }
    pre.textContent = out.join("\n");
  }

  function updateDebugOverlay() {
    var panel = document.getElementById("plexiscript-debug-overlay");
    if (!panel) return;
    var strong = panel.querySelector(".plexiscript-debug-header strong");
    if (strong) {
      if (state.debugState && state.debugState.paused) {
        strong.textContent = "Paused at line " + state.debugState.line;
        panel.classList.add("is-paused");
      } else if (state.debugRunning) {
        strong.textContent = "Debugging…";
        panel.classList.remove("is-paused");
      } else {
        strong.textContent = "Debugging";
      }
    }
    var canStep = !!(state.debugSAB && state.debugState && state.debugState.paused);
    var resumeBtn = panel.querySelector(".plexiscript-debug-resume");
    if (resumeBtn) resumeBtn.disabled = !canStep;
    var stepBtns = panel.querySelectorAll(".plexiscript-debug-step");
    stepBtns.forEach(function (b) { b.disabled = !canStep; });
    renderDebugBreakpoints(panel);
    renderDebugStack(panel);
    renderDebugVars(panel);
    renderDebugSource(panel);
  }

  function closeDebugOverlay() {
    var panel = document.getElementById("plexiscript-debug-overlay");
    if (panel) panel.remove();
  }

  // ---- Terminal REPL -----------------------------------------------------

  function isStatementExpression(text) {
    return /^(var|let|const|function|if|for|while|do|switch|return|throw|try|class|import|export)\b/.test(text);
  }

  function onTerminalInputKeydown(e) {
    if (e.key !== "Enter") return;
    var input = e.target;
    var expr = String(input.value || "").trim();
    if (!expr) return;
    input.value = "";
    appendTerminalLine("> " + expr, "cmd");
    if (!isRunnableInBrowser(state.language)) {
      appendTerminalLine("The in-browser REPL evaluates JavaScript expressions only.", "error");
      return;
    }
    var source = expr;
    if (!isStatementExpression(expr)) {
      source = "var __repl = (" + expr + ");\nif (__repl !== undefined) console.log(__repl);";
    }
    runCodeSandboxed(source, {
      onEvent: function (ev) {
        if (!ev || ev.type === "done") return;
        appendTerminalLine(ev.message || "", ev.type === "error" ? "error" : "log");
      },
    });
  }


  // ---- Find & Replace ----

  function openFindReplace(replaceMode) {
    if (state.findBarVisible) {
      closeFindReplace();
      return;
    }
    state.findBarVisible = true;
    var view = state.editor;
    var container = view && view.dom ? view.dom.parentNode : null;
    if (!container) return;

    if (!state.findBarEl) {
      state.findBarEl = document.createElement("div");
      state.findBarEl.className = "plexiscript-findbar";
      state.findBarEl.id = MODAL_ID + "-findbar";
      var html =
        '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-find-input" placeholder="Find..." />' +
        '<span class="find-count" id="' + MODAL_ID + '-find-count">0</span>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-prev" title="Previous"><i class="ph ph-arrow-up"></i></button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-next" title="Next"><i class="ph ph-arrow-down"></i></button>' +
        '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-replace-input" placeholder="Replace..." />' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace" title="Replace">R</button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace-all" title="Replace All">All</button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-close" title="Close"><i class="ph ph-x"></i></button>';
      state.findBarEl.innerHTML = html;
    }

    if (replaceMode) {
      var repInput = $(MODAL_ID + "-replace-input");
      if (repInput) repInput.style.display = "";
      var repBtn = $(MODAL_ID + "-find-replace");
      if (repBtn) repBtn.style.display = "";
      var repAllBtn = $(MODAL_ID + "-find-replace-all");
      if (repAllBtn) repAllBtn.style.display = "";
    } else {
      var repInput2 = $(MODAL_ID + "-replace-input");
      if (repInput2) repInput2.style.display = "none";
      var repBtn2 = $(MODAL_ID + "-find-replace");
      if (repBtn2) repBtn2.style.display = "none";
      var repAllBtn2 = $(MODAL_ID + "-find-replace-all");
      if (repAllBtn2) repAllBtn2.style.display = "none";
    }

    if (!state.findBarEl.parentNode) {
      var wrap = container.parentNode;
      wrap.insertBefore(state.findBarEl, container);
    }
    state.findBarEl.classList.remove("hidden");
    setTimeout(function () {
      var input = $(MODAL_ID + "-find-input");
      if (input) input.focus();
    }, 50);

    wireFindBar();
  }

  function closeFindReplace() {
    if (state.findBarEl && state.findBarEl.parentNode) {
      state.findBarEl.classList.add("hidden");
    }
    state.findBarVisible = false;
    if (state.editor) focusModule();
  }

  var findCurrentMatch = 0;
  var findMatches = [];

  function wireFindBar() {
    var input = $(MODAL_ID + "-find-input");
    var prevBtn = $(MODAL_ID + "-find-prev");
    var nextBtn = $(MODAL_ID + "-find-next");
    var replaceBtn = $(MODAL_ID + "-find-replace");
    var replaceAllBtn = $(MODAL_ID + "-find-replace-all");
    var closeBtn = $(MODAL_ID + "-find-close");

    if (!input) return;

    var newHandler = function () {
      findInCode(1);
    };

    input.removeEventListener("input", newHandler);
    input.addEventListener("input", newHandler);

    if (prevBtn) {
      prevBtn.onclick = function () { findInCode(-1); };
    }
    if (nextBtn) {
      nextBtn.onclick = function () { findInCode(1); };
    }
    if (replaceBtn) {
      replaceBtn.onclick = function () {
        replaceInCode();
      };
    }
    if (replaceAllBtn) {
      replaceAllBtn.onclick = function () {
        replaceAllInCode();
      };
    }
    if (closeBtn) {
      closeBtn.onclick = closeFindReplace;
    }
  }

  function findInCode(direction) {
    if (!state.editor) return;
    var input = $(MODAL_ID + "-find-input");
    if (!input) return;
    var query = input.value;
    var text = getContentModule();
    if (!query) {
      var countEl2 = $(MODAL_ID + "-find-count");
      if (countEl2) countEl2.textContent = "0";
      clearSelection();
      return;
    }

    var lowerText = text.toLowerCase();
    var lowerQuery = query.toLowerCase();

    findMatches = [];
    var idx = 0;
    while ((idx = lowerText.indexOf(lowerQuery, idx)) !== -1) {
      findMatches.push(idx);
      idx += query.length;
    }

    var countEl = $(MODAL_ID + "-find-count");
    if (countEl) countEl.textContent = String(findMatches.length);

    if (findMatches.length === 0) {
      clearSelection();
      return;
    }

    if (direction > 0) {
      findCurrentMatch++;
      if (findCurrentMatch >= findMatches.length) findCurrentMatch = 0;
    } else {
      findCurrentMatch--;
      if (findCurrentMatch < 0) findCurrentMatch = findMatches.length - 1;
    }

    var pos = findMatches[findCurrentMatch];
    selectRange(pos, pos + query.length);
  }

  function selectRange(start, end) {
    if (!state.editor) return;
    var view = getViewModule();
    if (!view) return;
    focusModule();
    view.dispatch({
      selection: { anchor: start, head: end },
      scrollIntoView: true,
    });
  }

  function clearSelection() {
    var view = getViewModule();
    if (!view) return;
    var head = view.state.selection.main.head;
    view.dispatch({ selection: { anchor: head, head: head } });
  }

  function replaceInCode() {
    if (!state.editor) return;
    var replaceInput = $(MODAL_ID + "-replace-input");
    if (!replaceInput) return;
    var replacement = replaceInput.value;
    if (hasSelectionModule()) {
      replaceSelectionModule(replacement);
      findInCode(1);
    }
  }

  function replaceAllInCode() {
    if (!state.editor) return;
    var input = $(MODAL_ID + "-find-input");
    var replaceInput = $(MODAL_ID + "-replace-input");
    if (!input || !replaceInput) return;
    var query = input.value;
    var replacement = replaceInput.value;
    if (!query) return;

    var text = getContentModule();
    var regex = new RegExp(escapeRegExp(query), "gi");
    var newText = text.replace(regex, replacement);
    setContentModule(newText);
    onLocalContentChange(getContentModule());

    updateCursorPosition();
    var countEl = $(MODAL_ID + "-find-count");
    if (countEl) countEl.textContent = "0";
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

   // ---- Download ----

   function getExtensionForLanguage(lang) {
     var map = {
       python: "py", typescript: "ts", javascript: "js", java: "java",
       c: "c", cpp: "cpp", csharp: "cs", go: "go", rust: "rs", ruby: "rb",
       php: "php", swift: "swift", kotlin: "kt", r: "r", scala: "scala",
       bash: "sh", sql: "sql", json: "json", xml: "xml", html: "html",
       yaml: "yaml", toml: "toml", markdown: "md", latex: "tex", css: "css",
       dockerfile: "dockerfile", graphql: "graphql", lua: "lua", perl: "pl",
       haskell: "hs", elixir: "ex", nim: "nim", plaintext: "txt",
       ini: "ini", proto: "proto", makefile: "Makefile", dart: "dart",
       cshtml: "cshtml", razor: "razor",
     };
     return map[lang] || "txt";
   }

   function downloadFile() {
     if (!state.editor) return;
     var content = getContentModule();
     var ext = getExtensionForLanguage(state.language);
     var filename = (state.filename || "untitled").replace(/\.[^.]+$/, "") + "." + ext;
     var blob = new Blob([content], { type: "text/plain" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Undo / Redo ----

  function undo() {
    if (!state.editor || state.readOnly) return;
    undoModule();
    updateCursorPosition();
    updateUndoButtons();
  }

  function redo() {
    if (!state.editor || state.readOnly) return;
    redoModule();
    updateCursorPosition();
    updateUndoButtons();
  }

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = !canUndoModule() || state.readOnly;
    if (redoBtn) redoBtn.disabled = !canRedoModule() || state.readOnly;
  }

  // ---- Status Bar ----

  function updateStatusBar() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var text = getContentModule();
    var lines = (text || "").split("\n").length;
    var size = new Blob([text || ""]).size;
    var sizeKB = (size / 1024).toFixed(1);
    statusEl.innerHTML =
      '<span><i class="ph ph-file-code"></i> ' + escapeHtmlText(state.filename) + '</span>' +
      '<span><i class="ph ph-code"></i> ' + escapeHtmlText(state.language) + '</span>' +
      '<span><i class="ph ph-cursor"></i> Ln ' + state.currentLine + ', Col ' + state.currentCol + '</span>' +
      '<span><i class="ph ph-text-align-left"></i> ' + lines + ' lines</span>' +
      '<span><i class="ph ph-database"></i> ' + sizeKB + ' KB</span>';
  }

  // ---- Serialization ----

  function serializeToPayload() {
    // Persist the editor buffer into the active file, then serialize the
    // whole project (files + commit history) inside the legacy `source` JSON
    // so a single artifact payload carries the full multi-file project.
    flushActiveFileContent();
    var project = projectToPayload(state.files, state.activeFileId, state.language);
    var source = JSON.stringify({
      version: 2,
      language: state.language,
      filename: project.filename,
      content: project.content,
      files: project.files,
      active_file_id: state.activeFileId,
      commits: state.commits,
      theme: state.theme,
      tab_size: state.tabSize,
      font_size: state.fontSize,
      word_wrap: state.wordWrap,
    });
    return {
      source: source,
      language: state.language,
      content: project.content,
      filename: project.filename,
    };
  }

  function loadFromPayload(payload) {
    if (!payload || !payload.source) return;
    try {
      var data = typeof payload.source === "string" ? JSON.parse(payload.source) : payload.source;

      // Project state: a multi-file project (files array) or a legacy single
      // file. `active_file_id` records which tab was open when saved.
      if (Array.isArray(data.files) && data.files.length) {
        state.files = projectFromPayload({ files: data.files });
        var preferredId = data.active_file_id;
        var found = state.files.some(function (f) { return f.id === preferredId; });
        state.activeFileId = found ? preferredId : state.files[0].id;
      } else {
        state.files = projectFromPayload({ content: data.content, filename: data.filename });
        state.activeFileId = state.files.length ? state.files[0].id : null;
      }
      state.commits = sanitizeCommits(data.commits);

      var activeFile = currentActiveFile();
      if (activeFile && data.content !== undefined && state.editor) {
        setContentModule(activeFile.content !== undefined ? activeFile.content : data.content);
      } else if (data.content !== undefined && state.editor) {
        setContentModule(data.content);
      }
      syncContentBaseline();
      if (data.language) state.language = data.language;
      if (activeFile) state.filename = activeFile.name;
      else if (data.filename) state.filename = data.filename;
      if (data.theme) state.theme = data.theme;
      if (data.tab_size) state.tabSize = data.tab_size;
      if (data.font_size) state.fontSize = data.font_size;
      if (data.word_wrap !== undefined) state.wordWrap = data.word_wrap;

      if (state.editor) {
        setFontSizeModule(state.fontSize);
        setTabSizeModule(state.tabSize);
        setWordWrapModule(state.wordWrap);
        setLanguageModule(state.language);
      }

      applyTheme();
      renderFileTabs();
      updateCursorPosition();
      updateStatusBar();
      updateUndoButtons();

      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
      var themeSelect = $(MODAL_ID + "-theme");
      if (themeSelect) themeSelect.value = state.theme;

      var labelEl = $(MODAL_ID + "-font-label");
      if (labelEl) labelEl.textContent = String(state.fontSize);
    } catch {
      // ignore parse errors
    }
  }

  // ---- Snapshot Persistence ----

  async function persistSnapshot(force) {
    if (state.readOnly || !state.artifactId || state.closed) return;
    // Bounded persistence: skip the full-payload serialize/upload when the
    // buffer hasn't changed since the last flush.
    if (!force && !state.dirty) return;
    var payload = serializeToPayload();
    var summary = state.filename + " - " + state.language;
    try {
      if (typeof window.PlexiAPI !== "undefined" &&
          typeof window.PlexiAPI.updateArtifact === "function") {
        var res = await window.PlexiAPI.updateArtifact(state.artifactId, {
          payload: payload,
          summary: summary,
        });
        if (res && res.error && typeof window.showToast === "function") {
          window.showToast("Save failed: " + (res.error.message || "error"), "error");
        } else {
          state.dirty = false;
        }
      } else {
        state.dirty = false;
      }
    } catch {
      // best-effort; retry on the next interval while still dirty
    }
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(function () { void persistSnapshot(); }, SNAPSHOT_INTERVAL_MS);
  }

  // ---- Modal Lifecycle ----

   function ensureModal(opts) {
     if ($(MODAL_ID)) return;

     var toolbarHtml = buildToolbarHtml();

     var editorHtml =
       '<div class="plexiscript-file-tabs" id="' + MODAL_ID + '-file-tabs"></div>' +
       '<div class="plexiscript-container" id="' + MODAL_ID + '-container">' +
       '</div>' +
       '<div class="plexiscript-terminal hidden" id="' + MODAL_ID + '-terminal">' +
         '<div class="plexiscript-terminal-head">' +
           '<span>Terminal</span>' +
           '<button class="plexiscript-tb-btn" id="' + MODAL_ID + '-terminal-clear" title="Clear"><i class="ph ph-trash"></i></button>' +
         '</div>' +
         '<div class="plexiscript-terminal-out" id="' + MODAL_ID + '-terminal-out"></div>' +
         '<div class="plexiscript-terminal-inputrow">' +
           '<span class="plexiscript-terminal-prompt">&gt;</span>' +
           '<input type="text" class="plexiscript-terminal-input" id="' + MODAL_ID + '-terminal-input" placeholder="Evaluate a JS expression…" />' +
         '</div>' +
       '</div>';

     var statusHtml =
       '<div class="plexiscript-statusbar" id="' + MODAL_ID + '-status">' +
         '<span><i class="ph ph-file-code"></i> ' + escapeHtmlText(state.filename) + '</span>' +
       '</div>';

     var contentHtml = toolbarHtml + editorHtml + statusHtml;

     if (typeof window.ArtifactPanel === "undefined") {
       _createFallbackModal(contentHtml);
       return;
     }

     window.ArtifactPanel.createPanel({
       modalId: MODAL_ID,
       title: state.artifact && state.artifact.title ? state.artifact.title : "Plexiscript",
       icon: PHOSPHOR_ICON("code"),
       contentHtml: contentHtml,
       attachTo: opts && opts.attachTo,
       onOpen: function () {
         var container = $(MODAL_ID + "-container");
           if (container && !state.editor) {
             createEditor(container);
             if (state.artifact && state.artifact.payload) {
               loadFromPayload(state.artifact.payload);
             } else {
               updateStatusBar();
             }
             wireToolbarActions();
             if (state.artifact && state.artifact.payload) {
               var payload = state.artifact.payload;
               if (payload.source) loadFromPayload(payload);
             }
             if (!state.readOnly) {
               startSnapshotTimer();
             }
           }
       },
       onClose: closePlexiscript,
     });
   }

   function _createFallbackModal(contentHtml) {
     var overlay = document.createElement('div');
     overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;';
     overlay.id = MODAL_ID + '-overlay';

      var modal = document.createElement('div');
      modal.style.cssText = 'position:relative;background:#1e1e2e;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,0.5);max-width:90vw;max-height:90vh;width:800px;display:flex;flex-direction:column;overflow:hidden;border:1px solid #313244;';

     var header = document.createElement('div');
     header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#1e1e2e;color:#fff;cursor:move;user-select:none;';
     header.innerHTML = '<span style="font-weight:bold;">Plexiscript</span>';

     var closeBtnEl = document.createElement('button');
     closeBtnEl.style.cssText = 'background:none;border:none;color:#fff;cursor:pointer;font-size:18px;padding:4px 8px;';
     closeBtnEl.textContent = '\u00d7';
     closeBtnEl.addEventListener('click', closePlexiscript);
     header.appendChild(closeBtnEl);

     var body = document.createElement('div');
     body.style.cssText = 'flex:1;overflow:auto;background:#1e1e2e;';
     body.innerHTML = contentHtml;

     modal.appendChild(header);
     modal.appendChild(body);
     overlay.appendChild(modal);

     var offsetX = 0, offsetY = 0, isDragging = false;
     header.addEventListener('mousedown', function (e) {
       isDragging = true;
       offsetX = e.clientX - modal.offsetLeft;
       offsetY = e.clientY - modal.offsetTop;
     });
     document.addEventListener('mousemove', function (e) {
       if (!isDragging) return;
       modal.style.left = (e.clientX - offsetX) + 'px';
       modal.style.top = (e.clientY - offsetY) + 'px';
     });
     document.addEventListener('mouseup', function () {
       isDragging = false;
     });

     document.body.appendChild(overlay);

     state._fallbackOverlay = overlay;
     state._fallbackModal = modal;

     setTimeout(function () {
       var container = $(MODAL_ID + "-container");
         if (container && !state.editor) {
           createEditor(container);
           if (state.artifact && state.artifact.payload) {
             loadFromPayload(state.artifact.payload);
           } else {
             updateStatusBar();
           }
           wireToolbarActions();
           if (!state.readOnly) {
             startSnapshotTimer();
           }
         }
       }, 100);
   }

  // ---- Open / Create / Close ----

  function openPlexiscript(artifact, opts) {
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot open: missing artifact.", "error");
      }
      return;
    }
    if (artifact.artifact_type && artifact.artifact_type !== "plexiscript") {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not a Plexiscript code file.", "info");
      }
      return;
    }

    if (window.__STANDALONE__) {
      renderStandalone(artifact);
      return;
    }

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.peers = new Map();
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];

    // Detect language from title
    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    // Seed a single default file for a brand-new project. loadFromPayload
    // replaces this when the artifact already carries a payload.
    if (!state.files.length) {
      state.files = [{ id: "f1", name: state.filename, content: "" }];
      state.activeFileId = "f1";
    }

    ensureModal(opts);
    if (!$(MODAL_ID)) return;

    var titleEl = document.querySelector("#" + MODAL_ID + " .artifact-panel-title");
    if (titleEl) titleEl.textContent = artifact.title || ("Code #" + artifact.id);

    window.ArtifactPanel.openPanel(MODAL_ID);

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }

    if (state.presenceTimer) clearInterval(state.presenceTimer);
    state.presenceTimer = setInterval(pruneRemotePeers, 15000);

    if (!state.readOnly) {
      startSnapshotTimer();
    }
  }

  async function createPlexiscript(scope) {
    if (typeof window.PlexiAPI === "undefined" ||
        typeof window.PlexiAPI.createArtifact !== "function") {
      if (typeof window.showToast === "function") {
        window.showToast("Artifact API unavailable.", "error");
      }
      return;
    }

    var target = resolveScope(scope);
    var titled = (currentUserName() || "User") + "'s Code";
    var content = "";
    var source = JSON.stringify({
      version: 1,
      language: "plaintext",
      filename: "untitled.txt",
      content: content,
      theme: "plexidark",
      tab_size: 4,
      font_size: 13,
      word_wrap: false,
    });

    var body = Object.assign({}, target, {
      artifact_type: "plexiscript",
      title: titled,
      summary: "Code file",
      status: "live",
      payload: { source: source, language: "plaintext", content: content },
    });

    var res = await window.PlexiAPI.createArtifact(body);
    if (res && res.error) {
      if (typeof window.showToast === "function") {
        window.showToast("Could not create: " + (res.error.message || "forbidden"), "error");
      }
      return;
    }
    var artifact = res && (res.artifact || res);
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Created but no id returned.", "error");
      }
      return;
    }
    if (typeof window.ArtifactsPane !== "undefined" &&
        typeof window.ArtifactsPane.refresh === "function") {
      window.ArtifactsPane.refresh();
    }
    openPlexiscript(artifact);
  }

  function closePlexiscript() {
    if (state.closed) return;
    if (state.snapshotTimer) {
      clearInterval(state.snapshotTimer);
      state.snapshotTimer = null;
    }

    if (state.presenceTimer) {
      clearInterval(state.presenceTimer);
      state.presenceTimer = null;
    }

    if (state.artifactId && !state.readOnly) {
      persistSnapshot();
    }

    if (state.subscribed && state.artifactId) {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.unsubscribeArtifact === "function") {
        window.WebSocketManager.unsubscribeArtifact(state.artifactId);
      }
      state.subscribed = false;
    }

    // Stop any in-flight debug run before tearing down the editor.
    if (state.debugWorker) {
      try { state.debugWorker.terminate(); } catch {}
      state.debugWorker = null;
    }
    state.debugSAB = null;
    state.debugState = null;
    state.debugRunning = false;
    closeDebugOverlay();

    state.peers = new Map();
    state.remotePeers = new Map();
    state.lastEmittedContent = null;
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    destroyEditorModule();
    state.editor = null;
    state.gutter = null;
    state.textarea = null;
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];
    state.activeSnippet = null;

    if (typeof window.ArtifactPanel !== "undefined") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    }

    if (state._fallbackOverlay && state._fallbackOverlay.parentNode) {
      state._fallbackOverlay.parentNode.removeChild(state._fallbackOverlay);
    }
    state._fallbackOverlay = null;
    state._fallbackModal = null;
  }

  // ---- Standalone Mode ----

  function renderStandalone(artifact) {
    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.peers = new Map();
    state.undoStack = [];
    state.redoStack = [];
    state.files = [];
    state.activeFileId = null;
    state.commits = [];
    state.breakpoints = [];

    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    if (!state.files.length) {
      state.files = [{ id: "f1", name: state.filename, content: "" }];
      state.activeFileId = "f1";
    }

    document.body.innerHTML =
      '<div style="display:flex;flex-direction:column;height:100vh;background:#0b0f19;">' +
        buildToolbarHtml() +
        '<div style="flex:1;display:flex;min-height:0;" id="' + MODAL_ID + '-container"></div>' +
        '<div class="plexiscript-statusbar" id="' + MODAL_ID + '-status">' +
          '<span><i class="ph ph-file-code"></i> ' + escapeHtmlText(state.filename) + '</span>' +
        '</div>' +
      '</div>';

    document.title = (artifact.title || "Plexiscript") + " - Plexichat";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    var container = $(MODAL_ID + "-container");
    if (container) {
      createEditor(container);
    }

    if (artifact.payload) loadFromPayload(artifact.payload);

    updateCursorPosition();
    updateStatusBar();
    wireToolbarActions();

    if (!state.readOnly) {
      startSnapshotTimer();
    }

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }

    if (state.presenceTimer) clearInterval(state.presenceTimer);
    state.presenceTimer = setInterval(pruneRemotePeers, 15000);
  }

  // ---- Remote Operations + live collaboration ----------------------------

  function onLocalContentChange(newContent) {
    if (state.readOnly || state.closed || !state.artifactId) {
      state.lastEmittedContent = newContent;
      return;
    }
    var prev = state.lastEmittedContent == null ? "" : state.lastEmittedContent;
    state.lastEmittedContent = newContent;
    scheduleMinimapRefresh();
    var op = diffReplaceOp(prev, newContent);
    if (!op) return;
    adjustActiveSnippet(op);
    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function") {
      window.WebSocketManager.sendArtifactOp(state.artifactId, "edit", {
        type: "replace",
        index: op.index,
        length: op.length,
        text: op.text,
      });
    }
  }

  function broadcastPresence(force) {
    if (state.readOnly || state.closed || !state.artifactId) return;
    if (typeof window.WebSocketManager === "undefined" ||
        typeof window.WebSocketManager.sendArtifactOp !== "function") return;
    var now = Date.now();
    if (!force && now - state.presenceSentAt < 500) return;
    state.presenceSentAt = now;
    var pos = getCursorPositionModule();
    window.WebSocketManager.sendArtifactOp(state.artifactId, "presence", {
      cursor: { line: pos.line, ch: pos.ch },
      name: currentUserName(),
    });
  }

  function pruneRemotePeers() {
    var cutoff = Date.now() - 15000;
    var changed = false;
    state.remotePeers.forEach(function (p, id) {
      if (p.ts < cutoff) {
        state.remotePeers.delete(id);
        clearRemoteCursorModule(id);
        changed = true;
      }
    });
    if (changed) renderPresenceBadge();
  }

  function renderPresenceBadge() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var badge = statusEl.querySelector(".presence-badge");
    var count = state.remotePeers.size;
    if (!count) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "presence-badge";
      statusEl.appendChild(badge);
    }
    var names = [];
    state.remotePeers.forEach(function (p) { names.push(p.name); });
    badge.textContent = count + " editing: " + names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "");
  }

  function flashRemoteEditBadge() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var existing = statusEl.querySelector(".remote-active");
    if (!existing) {
      var badge = document.createElement("span");
      badge.className = "remote-active";
      badge.style.color = "#29d99b";
      badge.style.fontSize = "11px";
      badge.textContent = "Remote edit…";
      statusEl.appendChild(badge);
      setTimeout(function () {
        if (badge.parentNode) badge.parentNode.removeChild(badge);
      }, 2000);
    }
  }

  function handleRemoteOp(artifactId, actorId, op) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (String(actorId) === currentUserId()) return;
    if (!state.editor || !op || typeof op.op_type !== "string") return;

    if (op.op_type === "edit") {
      applyRemoteOpModule({
        type: op.type,
        index: op.index,
        length: op.length,
        text: op.text,
        content: op.content,
      });
      syncContentBaseline();
      updateCursorPosition();
      updateUndoButtons();
      flashRemoteEditBadge();
    } else if (op.op_type === "presence") {
      if (op.cursor && op.cursor.line != null) {
        var pos = lineChToOffsetModule(op.cursor.line, op.cursor.ch);
        state.remotePeers.set(String(actorId), { name: op.name || "User", ts: Date.now() });
        setRemoteCursorModule(actorId, op.name || "User", pos);
        renderPresenceBadge();
      }
    }
  }

  function handleRemoteSync(artifactIdOrContent, snapshot) {
    if (state.closed) return;
    var fullContent = null;
    if (snapshot && snapshot.payload) {
      fullContent = snapshot.payload.content || '';
    } else if (snapshot && snapshot.source) {
       try { var data = typeof snapshot.source === 'string' ? JSON.parse(snapshot.source) : snapshot.source; fullContent = data.content || ''; } catch { fullContent = ''; }
    } else if (typeof artifactIdOrContent === 'string') {
      fullContent = artifactIdOrContent;
      if (snapshot && snapshot.id) {
        if (String(snapshot.id) !== String(state.artifactId)) return;
      }
    }
    if (fullContent === null) return;

    if (!state.editor) return;

    applyRemoteContentModule(fullContent);
    syncContentBaseline();

    updateCursorPosition();
    updateStatusBar();
    updateUndoButtons();
  }

  // ---- Init ----

  function init() {
    window.openPlexiscript = openPlexiscript;
    window.createPlexiscript = createPlexiscript;
    if (!window.PlexiscriptManager) window.PlexiscriptManager = PlexiscriptManager;

    if (window.__STANDALONE__ && window.__ARTIFACT_DATA__) {
      openPlexiscript(window.__ARTIFACT_DATA__);
    }
  }

  return {
    init: init,
    open: openPlexiscript,
    create: createPlexiscript,
    close: closePlexiscript,
    handleRemoteOp: handleRemoteOp,
    handleRemoteSync: handleRemoteSync,
  };
})();

window.PlexiscriptManager = PlexiscriptManager;

export { PlexiscriptManager };
