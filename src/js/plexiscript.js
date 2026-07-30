import { createEditor, getContent, setContent, onChange, setLanguage, setTheme, setFontSize, setTabSize, setWordWrap, getCursorPosition, setCursorPosition, hasSelection, getSelectedText, replaceSelection } from './plexiscript/editor.js';
import { state as workspaceState, openFile, closeFile, setActiveFile, getActiveFile, getOpenFiles, saveFile, hasUnsavedChanges, renderFileTabs, updateTabActive } from './plexiscript/workspace.js';
import { LANGUAGES as LANGUAGES_MODULE, getLanguageFromExtension, getLanguageFromFilename, detectLanguage as detectLanguageModule } from './plexiscript/languages.js';
import { THEMES as THEMES_MODULE, getTheme, getAllThemeNames, applyTheme as applyThemeModule } from './plexiscript/themes.js';
import { connect as collabConnect, sendChange as collabSendChange, handleRemoteOp as collabHandleRemoteOp, handleRemoteSync as collabHandleRemoteSync, broadcastDelta, onRemoteChange, disconnect as collabDisconnect } from './plexiscript/collaboration.js';
import { registerShortcut, handleKeydown, defaultShortcuts, setHandler as setKeybindingHandler } from './plexiscript/keybindings.js';
import { BLOCKED_EXTENSIONS, MAX_FILE_SIZE, MAX_FILENAME_LENGTH, validateFile, validateExtension, detectBinary, sanitizePath } from './plexiscript/security.js';
import { openFilePicker, saveFileToFile, importFile, exportFileContent, readFileAsText, downloadBlob } from './plexiscript/file-handlers.js';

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
  };

  var PEER_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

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

  var BLOCKED_EXTENSIONS = [
    "exe", "dll", "dmg", "pkg", "bin", "wasm", "so", "o", "a",
    "class", "jar", "pyc", "pyo", "elf",
  ];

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

  var LANGUAGE_KEYWORDS = {
    python: [
      "False", "None", "True", "and", "as", "assert", "async", "await",
      "break", "class", "continue", "def", "del", "elif", "else", "except",
      "finally", "for", "from", "global", "if", "import", "in", "is",
      "lambda", "nonlocal", "not", "or", "pass", "raise", "return",
      "try", "while", "with", "yield", "self", "cls",
    ],
    javascript: [
      "async", "await", "break", "case", "catch", "class", "const",
      "continue", "debugger", "default", "delete", "do", "else", "enum",
      "export", "extends", "false", "finally", "for", "function", "if",
      "import", "in", "instanceof", "let", "new", "null", "of",
      "return", "super", "switch", "this", "throw", "true", "try",
      "typeof", "undefined", "var", "void", "while", "with", "yield",
    ],
    typescript: [
      "abstract", "any", "async", "await", "boolean", "break", "case",
      "catch", "class", "const", "constructor", "continue", "debugger",
      "declare", "default", "delete", "do", "else", "enum", "export",
      "extends", "false", "finally", "for", "function", "if", "implements",
      "import", "in", "infer", "instanceof", "interface", "is", "keyof",
      "let", "module", "namespace", "never", "new", "null", "number",
      "of", "package", "private", "protected", "public", "readonly",
      "record", "return", "satisfies", "static", "string", "super",
      "switch", "symbol", "this", "throw", "true", "try", "type",
      "typeof", "undefined", "unique", "unknown", "var", "void",
      "while", "with", "yield",
    ],
    go: [
      "break", "case", "chan", "const", "continue", "default", "defer",
      "else", "fallthrough", "for", "func", "go", "goto", "if",
      "import", "interface", "map", "package", "range", "return",
      "select", "struct", "switch", "type", "var", "true", "false",
      "nil", "int", "int8", "int16", "int32", "int64", "uint",
      "uint8", "uint16", "uint32", "uint64", "float32", "float64",
      "complex64", "complex128", "byte", "rune", "string", "bool",
      "error", "uintptr", "any",
    ],
    rust: [
      "Self", "abstract", "as", "async", "await", "become", "box", "break",
      "const", "continue", "crate", "do", "dyn", "else", "enum", "extern",
      "false", "final", "fn", "for", "if", "impl", "in", "let", "loop",
      "macro", "match", "mod", "move", "mut", "override", "priv", "pub",
      "ref", "return", "self", "static", "struct", "super", "trait",
      "true", "try", "type", "typeof", "unsafe", "use", "virtual",
      "where", "while", "yield", "i8", "i16", "i32", "i64", "i128",
      "isize", "u8", "u16", "u32", "u64", "u128", "usize", "f32", "f64",
      "bool", "char", "str", "String", "Vec", "Option", "Result",
    ],
    sql: [
      "ABORT", "ACTION", "ADD", "AFTER", "ALL", "ALTER", "AND", "AS",
      "ASC", "AUTO_INCREMENT", "BEGIN", "BETWEEN", "BIGINT", "BINARY",
      "BIT", "BLOB", "BOOL", "BOOLEAN", "BOTH", "BY", "CASCADE", "CASE",
      "CHAR", "CHECK", "COLLATE", "COLUMN", "COMMIT", "CONDITION",
      "CONSTRAINT", "CREATE", "CROSS", "CURRENT_DATE", "CURRENT_TIME",
      "CURRENT_TIMESTAMP", "DATABASE", "DATE", "DATETIME", "DECIMAL",
      "DECLARE", "DEFAULT", "DELETE", "DESC", "DESCRIBE", "DISTINCT",
      "DO", "DROP", "ELSE", "END", "ENUM", "ESCAPE", "EXCEPT", "EXISTS",
      "EXPLAIN", "FALSE", "FETCH", "FLOAT", "FOREIGN", "FROM", "FULL",
      "FUNCTION", "GLOBAL", "GRANT", "GROUP", "HAVING", "IF", "IGNORE",
      "IN", "INDEX", "INNER", "INSERT", "INT", "INTEGER", "INTERSECT",
      "INTERVAL", "INTO", "IS", "JOIN", "KEY", "LATERAL", "LEFT",
      "LIKE", "LIMIT", "LONG", "LONGBLOB", "LONGTEXT", "MATCH",
      "MEDIUMINT", "MEDIUMTEXT", "MODIFY", "NOT", "NULL", "NUMERIC",
      "OF", "OFFSET", "ON", "OPTIMIZE", "OR", "ORDER", "OUTER",
      "OUTPUT", "OVER", "PARTITION", "PRECISION", "PRIMARY", "PROCEDURE",
      "RANGE", "READ", "REAL", "REFERENCES", "REGEXP", "RENAME",
      "REPEAT", "REPLACE", "RESTRICT", "RETURN", "RETURNS", "REVOKE",
      "RIGHT", "ROLLBACK", "ROW", "ROWS", "SELECT", "SESSION", "SET",
      "SHOW", "SMALLINT", "SOME", "START", "TABLE", "TEXT", "THEN",
      "TIME", "TIMESTAMP", "TINYINT", "TO", "TRIGGER", "TRUE", "TRUNCATE",
      "UNION", "UNIQUE", "UNSIGNED", "UPDATE", "USE", "USING", "VALUE",
      "VALUES", "VARCHAR", "VIEW", "WHEN", "WHERE", "WHILE", "WINDOW",
      "WITH", "WRITE", "YEAR", "ZEROFILL",
    ],
    java: [
      "abstract", "assert", "boolean", "break", "byte", "case", "catch",
      "char", "class", "const", "continue", "default", "do", "double",
      "else", "enum", "extends", "false", "final", "finally", "float",
      "for", "goto", "if", "implements", "import", "instanceof", "int",
      "interface", "long", "native", "new", "null", "package", "private",
      "protected", "public", "return", "short", "static", "strictfp",
      "super", "switch", "synchronized", "this", "throw", "throws",
      "transient", "true", "try", "void", "volatile", "while", "var",
      "record", "sealed", "permits", "yield",
    ],
    cpp: [
      "alignas", "alignof", "and", "and_eq", "asm", "auto", "bitand",
      "bitor", "bool", "break", "case", "catch", "char", "char8_t",
      "char16_t", "char32_t", "class", "compl", "concept", "const",
      "consteval", "constexpr", "constinit", "continue", "co_await",
      "co_return", "co_yield", "decltype", "default", "delete", "do",
      "double", "dynamic_cast", "else", "enum", "explicit", "export",
      "extern", "false", "float", "for", "friend", "goto", "if",
      "inline", "int", "long", "mutable", "namespace", "new", "noexcept",
      "not", "not_eq", "nullptr", "operator", "or", "or_eq", "override",
      "private", "protected", "public", "register", "reinterpret_cast",
      "requires", "return", "short", "signed", "sizeof", "static",
      "static_assert", "static_cast", "struct", "switch", "template",
      "this", "throw", "true", "try", "typedef", "typeid", "typename",
      "union", "unsigned", "using", "virtual", "void", "volatile",
      "wchar_t", "while", "xor", "xor_eq", "int8_t", "uint8_t",
      "int16_t", "uint16_t", "int32_t", "uint32_t", "int64_t", "uint64_t",
      "size_t", "ssize_t", "ptrdiff_t", "nullptr_t",
    ],
    ruby: [
      "BEGIN", "END", "alias", "and", "begin", "break", "case", "class",
      "def", "defined?", "do", "else", "elsif", "end", "ensure", "false",
      "for", "if", "in", "module", "next", "nil", "not", "or", "redo",
      "rescue", "retry", "return", "self", "super", "then", "true",
      "undef", "unless", "until", "when", "while", "yield", "__ENCODING__",
      "__END__", "__FILE__", "__LINE__", "true", "false", "nil",
    ],
    php: [
      "__CLASS__", "__DIR__", "__FILE__", "__FUNCTION__", "__LINE__",
      "__METHOD__", "__NAMESPACE__", "__TRAIT__", "abstract", "and",
      "array", "as", "bool", "break", "callable", "case", "catch",
      "class", "clone", "const", "continue", "declare", "default",
      "die", "do", "echo", "else", "elseif", "empty", "enddeclare",
      "endfor", "endforeach", "endif", "endswitch", "endwhile", "eval",
      "exit", "extends", "false", "final", "finally", "float", "for",
      "foreach", "function", "global", "goto", "if", "implements",
      "include", "include_once", "instanceof", "insteadof", "int",
      "interface", "isset", "iterable", "list", "match", "mixed",
      "named", "namespace", "never", "new", "null", "object", "or",
      "print", "private", "protected", "public", "readonly", "require",
      "require_once", "return", "self", "static", "string", "switch",
      "throw", "trait", "true", "try", "unset", "use", "var", "void",
      "while", "xor", "yield",
    ],
    bash: [
      "case", "do", "done", "elif", "else", "esac", "fi", "for",
      "function", "if", "in", "select", "then", "until", "while",
      "time", "declare", "export", "local", "readonly", "return",
      "set", "shift", "source", "trap", "unset",
    ],
    lua: [
      "and", "break", "do", "else", "elseif", "end", "false", "for",
      "function", "goto", "if", "in", "local", "nil", "not", "or",
      "repeat", "return", "then", "true", "until", "while",
    ],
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
    var me = window.AppState && window.AppState.currentUser;
    if (!me) return true;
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

  function colorForPeer(actorId) {
    if (actorId == null) return "#b78bff";
    var hash = 0;
    var s = String(actorId);
    for (var i = 0; i < s.length; i++) {
      hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    }
    return PEER_COLORS[hash % PEER_COLORS.length];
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

  function validateFile(filename, content) {
    if (!filename) return { valid: false, reason: "No filename provided" };
    var ext = filename.split(".").pop().toLowerCase();
    if (BLOCKED_EXTENSIONS.indexOf(ext) !== -1) {
      return { valid: false, reason: "File extension ." + ext + " is not allowed" };
    }
    if (content && typeof content === "string") {
      for (var i = 0; i < content.length; i++) {
        if (content.charCodeAt(i) === 0) {
          return { valid: false, reason: "File contains binary data (null bytes)" };
        }
      }
    }
    return { valid: true, reason: "" };
  }

  function getKeywordsForLanguage(lang) {
    var keywords = LANGUAGE_KEYWORDS[lang];
    return keywords || [];
  }

function applySyntaxHighlighting() {
     if (!state.editor) return;
     var raw = state.editor.innerText || state.editor.textContent || "";
     if (!raw) {
       state.editor.textContent = "";
       return;
     }

     var escaped = escapeHtmlText(raw);
     var lang = state.language;

     var html = escaped;

     html = html.replace(/(["'`])(?:(?!\1|\\).|\\.)*\1/g, function (m) {
       return '<span class="syn-string">' + m + "</span>";
     });

     if (lang === "python" || lang === "ruby" || lang === "bash" || lang === "yaml" || lang === "toml" || lang === "ini" || lang === "r" || lang === "lua" || lang === "makefile") {
       html = html.replace(/(#[^\n]*)/g, '<span class="syn-comment">$1</span>');
     }
     if (lang === "javascript" || lang === "typescript" || lang === "go" || lang === "rust" || lang === "cpp" || lang === "java" || lang === "php" || lang === "swift" || lang === "kotlin" || lang === "scala" || lang === "dart" || lang === "css") {
       html = html.replace(/(\/\/[^\n]*)/g, '<span class="syn-comment">$1</span>');
     }
     if (lang === "html" || lang === "xml") {
       html = html.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="syn-comment">$1</span>');
     }
     if (lang === "cpp" || lang === "java" || lang === "javascript" || lang === "typescript" || lang === "css") {
       html = html.replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="syn-comment">$1</span>');
     }
     if (lang === "sql") {
       html = html.replace(/(--[^\n]*)/g, '<span class="syn-comment">$1</span>');
     }

     var keywords = getKeywordsForLanguage(lang);
     if (keywords.length > 0) {
       var kwPattern = keywords
         .slice()
         .sort(function (a, b) { return b.length - a.length; })
         .map(function (kw) { return kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); })
         .join("|");
       if (kwPattern) {
         var kwRegex = new RegExp("\\b(" + kwPattern + ")\\b", "g");
         html = html.replace(kwRegex, '<span class="syn-keyword">$1</span>');
       }
     }

     html = html.replace(/\b(\d+\.?\d*)\b/g, '<span class="syn-number">$1</span>');

state.editor.innerHTML = html;
    }

    function _applyInsertText(editorEl, op) {
      if (!op.text && op.text !== "") return false;
      var text = op.text || "";
      var currentText = editorEl.innerText || "";
      var offset = op.offset != null ? op.offset : currentText.length;
      var before = currentText.substring(0, offset);
      var after = currentText.substring(offset);
      editorEl.innerText = before + text + after;
      return true;
    }

    function _applyDeleteText(editorEl, op) {
      var currentText = editorEl.innerText || "";
      var offset = op.offset != null ? op.offset : 0;
      var length = op.length != null ? op.length : 1;
      var before = currentText.substring(0, offset);
      var after = currentText.substring(offset + length);
      editorEl.innerText = before + after;
      return true;
    }

    function _applyFormatText(editorEl, op) {
      return true;
    }

    function _applyReplaceAll(editorEl, op) {
      if (typeof op.fullContent === "string") {
        editorEl.innerText = op.fullContent;
      } else if (op.fullContent && op.fullContent.document && op.fullContent.document.content_html) {
        editorEl.innerText = op.fullContent.document.content_html;
      } else {
        return false;
      }
      return true;
    }

  function updateLineNumbers() {
    if (!state.gutter) return;
    var text = state.editor ? (state.editor.innerText || state.editor.textContent || "") : "";
    var lines = text.split("\n");
    var count = lines.length;
    state.gutter.innerHTML = "";
    for (var i = 1; i <= count; i++) {
      var div = document.createElement("div");
      div.className = "plexiscript-line-num";
      div.textContent = String(i);
      state.gutter.appendChild(div);
    }
  }

  function updateCursorPosition() {
    if (!state.editor) return;
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    var range = sel.getRangeAt(0);
    var node = range.startContainer;
    var offset = range.startOffset;
    var text = state.editor.innerText || state.editor.textContent || "";
    var before = "";
    function walkBefore(n) {
      if (n === state.editor) return;
      var parent = n.parentNode;
      if (!parent) return;
      var idx = Array.prototype.indexOf.call(parent.childNodes, n);
      for (var i = 0; i < idx; i++) {
        var child = parent.childNodes[i];
        before += child.textContent || "";
      }
      if (parent !== state.editor) {
        walkBefore(parent);
      }
    }
    walkBefore(node);
    if (node.nodeType === 3) {
      before += node.textContent.substring(0, offset);
    }
    var fullText = text;
    var pos = before.length;
    var lines = fullText.substring(0, pos).split("\n");
    state.currentLine = lines.length;
    state.currentCol = lines[lines.length - 1].length + 1;
    updateStatusBar();
  }

  function createEditor(container) {
    var wrap = document.createElement("div");
    wrap.className = "plexiscript-editor-wrap";

    var gutter = document.createElement("div");
    gutter.className = "plexiscript-gutter";
    gutter.id = MODAL_ID + "-gutter";
    state.gutter = gutter;

    var editor = document.createElement("div");
    editor.className = "plexiscript-editor";
    editor.id = MODAL_ID + "-editor";
    editor.contentEditable = !state.readOnly;
    editor.spellcheck = false;
    editor.style.fontSize = state.fontSize + "px";
    editor.style.tabSize = String(state.tabSize);
    if (state.wordWrap) {
      editor.style.whiteSpace = "pre-wrap";
      editor.style.wordWrap = "break-word";
    }

    var textarea = document.createElement("textarea");
    textarea.className = "plexiscript-hidden-textarea";
    textarea.id = MODAL_ID + "-textarea";
    textarea.style.position = "absolute";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    textarea.style.width = "1px";
    textarea.style.height = "1px";
    state.textarea = textarea;

    wrap.appendChild(gutter);
    wrap.appendChild(editor);
    wrap.appendChild(textarea);
    container.appendChild(wrap);

    state.editor = editor;

    applyTheme();

    editor.addEventListener("input", function () {
      if (state.ignoreInput) return;
      if (!state.readOnly) {
        saveUndoState();
        updateLineNumbers();
        applySyntaxHighlighting();
        updateCursorPosition();
      }
    });

    editor.addEventListener("keydown", function (e) {
      if (e.key === "Tab") {
        e.preventDefault();
        if (state.readOnly) return;
        var spaces = " ".repeat(state.tabSize);
        document.execCommand("insertText", false, spaces);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        persistSnapshot();
        if (typeof window.showToast === "function") {
          window.showToast("File saved", "success");
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Z") {
        e.preventDefault();
        redo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "y") {
        e.preventDefault();
        redo();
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

    editor.addEventListener("scroll", function () {
      if (state.gutter) {
        state.gutter.scrollTop = editor.scrollTop;
      }
    });

    editor.addEventListener("click", updateCursorPosition);
    editor.addEventListener("keyup", updateCursorPosition);

    return editor;
  }

  function applyTheme() {
    var theme = THEMES[state.theme] || THEMES.plexidark;
    var editor = state.editor;
    if (!editor) return;
    editor.style.setProperty("--plexiscript-bg", theme.bg);
    editor.style.setProperty("--plexiscript-fg", theme.fg);
    editor.style.setProperty("--plexiscript-accent", theme.accent);
    editor.style.background = theme.bg;
    editor.style.color = theme.fg;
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
        applySyntaxHighlighting();
        updateStatusBar();
      }
    });

    $(MODAL_ID + "-theme").addEventListener("change", function () {
      state.theme = this.value;
      applyTheme();
      if (state.editor) applySyntaxHighlighting();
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
      var content = state.editor.innerText || state.editor.textContent || "";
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
      if (state.gutter) {
        state.gutter.style.display = state.showLineNumbers ? "" : "none";
      }
    });
    var linesBtn = $(MODAL_ID + "-toggle-lines");
    linesBtn.classList.toggle("active", state.showLineNumbers);

    $(MODAL_ID + "-toggle-wrap").addEventListener("click", function () {
      state.wordWrap = !state.wordWrap;
      this.classList.toggle("active", state.wordWrap);
      if (state.editor) {
        state.editor.style.whiteSpace = state.wordWrap ? "pre-wrap" : "pre";
        state.editor.style.wordWrap = state.wordWrap ? "break-word" : "normal";
      }
    });
    var wrapBtn = $(MODAL_ID + "-toggle-wrap");
    wrapBtn.classList.toggle("active", state.wordWrap);

    $(MODAL_ID + "-toggle-minimap").addEventListener("click", function () {
      state.showMinimap = !state.showMinimap;
      this.classList.toggle("active", state.showMinimap);
    });
    var minimapBtn = $(MODAL_ID + "-toggle-minimap");
    minimapBtn.classList.toggle("active", state.showMinimap);

    $(MODAL_ID + "-find").addEventListener("click", function () {
      openFindReplace(false);
    });

    $(MODAL_ID + "-replace").addEventListener("click", function () {
      openFindReplace(true);
    });

    $(MODAL_ID + "-font-minus").addEventListener("click", function () {
      state.fontSize = Math.max(8, state.fontSize - 1);
      if (state.editor) state.editor.style.fontSize = state.fontSize + "px";
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });

    $(MODAL_ID + "-font-plus").addEventListener("click", function () {
      state.fontSize = Math.min(40, state.fontSize + 1);
      if (state.editor) state.editor.style.fontSize = state.fontSize + "px";
      $(MODAL_ID + "-font-label").textContent = String(state.fontSize);
    });
  }

  // ---- Find & Replace ----

  function openFindReplace(replaceMode) {
    if (state.findBarVisible) {
      closeFindReplace();
      return;
    }
    state.findBarVisible = true;
    var container = state.editor ? state.editor.parentNode : null;
    if (!container) return;

    if (!state.findBarEl) {
      state.findBarEl = document.createElement("div");
      state.findBarEl.className = "plexiscript-findbar";
      state.findBarEl.id = MODAL_ID + "-findbar";
      var html =
        '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-find-input" placeholder="Find..." />' +
        '<span class="find-count" id="' + MODAL_ID + '-find-count">0</span>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-prev" title="Previous"><i class="ph ph-arrow-up"></i></button>' +
        '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-next" title="Next"><i class="ph ph-arrow-down"></i></button>';
      if (replaceMode) {
        html +=
          '<input type="text" class="plexiscript-find-input" id="' + MODAL_ID + '-replace-input" placeholder="Replace..." />' +
          '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace" title="Replace">R</button>' +
          '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-replace-all" title="Replace All">All</button>';
      }
      html += '<button class="plexiscript-find-btn" id="' + MODAL_ID + '-find-close" title="Close"><i class="ph ph-x"></i></button>';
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
    if (state.editor) state.editor.focus();
  }

  var findCurrentMatch = 0;
  var findMatches = [];

  function wireFindBar() {
    var input = $(MODAL_ID + "-find-input");
    var countEl = $(MODAL_ID + "-find-count");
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
    var text = state.editor.innerText || state.editor.textContent || "";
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
    state.editor.focus();
    var range = document.createRange();
    var charIndex = 0;
    var found = false;

    function traverseNodes(node) {
      if (found === "done") return;
      if (node.nodeType === 3) {
        var len = node.textContent.length;
        if (charIndex + len >= start && !found) {
          range.setStart(node, start - charIndex);
          found = true;
        }
        if (found && charIndex + len >= end) {
          range.setEnd(node, end - charIndex);
          found = "done";
        }
        charIndex += len;
      } else if (node.nodeType === 1 && node.childNodes) {
        for (var i = 0; i < node.childNodes.length; i++) {
          traverseNodes(node.childNodes[i]);
          if (found === "done") break;
        }
      }
    }
    traverseNodes(state.editor);
    if (found) {
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function clearSelection() {
    var sel = window.getSelection();
    sel.removeAllRanges();
  }

  function replaceInCode() {
    if (!state.editor) return;
    var replaceInput = $(MODAL_ID + "-replace-input");
    if (!replaceInput) return;
    var replacement = replaceInput.value;
    var sel = window.getSelection();
    if (sel.rangeCount && sel.toString()) {
      document.execCommand("insertText", false, replacement);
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

    state.ignoreInput = true;
    var text = state.editor.innerText || "";
    var regex = new RegExp(escapeRegExp(query), "gi");
    var newText = text.replace(regex, replacement);
    state.editor.textContent = newText;
    state.ignoreInput = false;

    updateLineNumbers();
    applySyntaxHighlighting();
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
     var content = state.editor.innerText || "";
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

  function saveUndoState() {
    if (!state.editor) return;
    state.undoStack.push(state.editor.innerHTML);
    if (state.undoStack.length > 100) state.undoStack.shift();
    state.redoStack = [];
    updateUndoButtons();
  }

  function undo() {
    if (state.undoStack.length === 0 || !state.editor || state.readOnly) return;
    state.redoStack.push(state.editor.innerHTML);
    state.ignoreInput = true;
    state.editor.innerHTML = state.undoStack.pop();
    state.ignoreInput = false;
    updateLineNumbers();
    applySyntaxHighlighting();
    updateUndoButtons();
  }

  function redo() {
    if (state.redoStack.length === 0 || !state.editor || state.readOnly) return;
    state.undoStack.push(state.editor.innerHTML);
    state.ignoreInput = true;
    state.editor.innerHTML = state.redoStack.pop();
    state.ignoreInput = false;
    updateLineNumbers();
    applySyntaxHighlighting();
    updateUndoButtons();
  }

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0 || state.readOnly;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0 || state.readOnly;
  }

  // ---- Status Bar ----

  function updateStatusBar() {
    var statusEl = $(MODAL_ID + "-status");
    if (!statusEl) return;
    var lines = state.editor ? (state.editor.innerText || "").split("\n").length : 1;
    var size = state.editor ? new Blob([state.editor.innerText || ""]).size : 0;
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
    var content = state.editor ? (state.editor.innerText || "") : "";
    var source = JSON.stringify({
      version: 1,
      language: state.language,
      filename: state.filename,
      content: content,
      theme: state.theme,
      tab_size: state.tabSize,
      font_size: state.fontSize,
      word_wrap: state.wordWrap,
    });
    return {
      source: source,
      language: state.language,
      content: content,
    };
  }

  function loadFromPayload(payload) {
    if (!payload || !payload.source) return;
    try {
      var data = typeof payload.source === "string" ? JSON.parse(payload.source) : payload.source;
      if (data.content !== undefined) {
        state.ignoreInput = true;
        if (state.editor) {
          state.editor.textContent = data.content;
        }
        state.ignoreInput = false;
      }
      if (data.language) state.language = data.language;
      if (data.filename) state.filename = data.filename;
      if (data.theme) state.theme = data.theme;
      if (data.tab_size) state.tabSize = data.tab_size;
      if (data.font_size) state.fontSize = data.font_size;
      if (data.word_wrap !== undefined) state.wordWrap = data.word_wrap;

      if (state.editor) {
        state.editor.style.fontSize = state.fontSize + "px";
        state.editor.style.tabSize = String(state.tabSize);
        if (state.wordWrap) {
          state.editor.style.whiteSpace = "pre-wrap";
          state.editor.style.wordWrap = "break-word";
        } else {
          state.editor.style.whiteSpace = "pre";
          state.editor.style.wordWrap = "normal";
        }
      }

      applyTheme();
      updateLineNumbers();
      applySyntaxHighlighting();
      updateCursorPosition();
      updateStatusBar();

      var langSelect = $(MODAL_ID + "-language");
      if (langSelect) langSelect.value = state.language;
      var themeSelect = $(MODAL_ID + "-theme");
      if (themeSelect) themeSelect.value = state.theme;

      var labelEl = $(MODAL_ID + "-font-label");
      if (labelEl) labelEl.textContent = String(state.fontSize);
    } catch (e) {
      // ignore parse errors
    }
  }

  // ---- Snapshot Persistence ----

  async function persistSnapshot() {
    if (state.readOnly || !state.artifactId || state.closed) return;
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
        }
      }
    } catch (e) {
      // best-effort
    }
  }

  function startSnapshotTimer() {
    if (state.snapshotTimer) clearInterval(state.snapshotTimer);
    state.snapshotTimer = setInterval(function () { void persistSnapshot(); }, SNAPSHOT_INTERVAL_MS);
  }

  // ---- Modal Lifecycle ----

   function ensureModal() {
     if ($(MODAL_ID)) return;

     var toolbarHtml = buildToolbarHtml();

     var editorHtml =
       '<div class="plexiscript-container" id="' + MODAL_ID + '-container">' +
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
       onOpen: function () {
         var container = $(MODAL_ID + "-container");
         if (container && !state.editor) {
           createEditor(container);
           if (state.artifact && state.artifact.payload) {
             loadFromPayload(state.artifact.payload);
           } else {
             updateLineNumbers();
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
           updateLineNumbers();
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

  function openPlexiscript(artifact) {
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

    // Detect language from title
    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    ensureModal();
    if (!$(MODAL_ID)) return;

    var titleEl = document.querySelector("#" + MODAL_ID + " .artifact-panel-title");
    if (titleEl) titleEl.textContent = artifact.title || ("Code #" + artifact.id);

    window.ArtifactPanel.openPanel(MODAL_ID);

    if (typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.subscribeArtifact === "function") {
      window.WebSocketManager.subscribeArtifact(state.artifactId);
      state.subscribed = true;
    }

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

    state.peers = new Map();
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    state.editor = null;
    state.gutter = null;
    state.textarea = null;
    state.undoStack = [];
    state.redoStack = [];

    if (typeof window.ArtifactPanel !== "undefined") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    }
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

    var title = artifact.title || "untitled.txt";
    state.filename = title;
    state.language = detectLanguage(title);

    if (artifact.payload) loadFromPayload(artifact.payload);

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

    updateLineNumbers();
    applySyntaxHighlighting();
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
  }

  // ---- Remote Operations ----

  function handleRemoteOp(artifactId, actorId, op) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (String(actorId) === currentUserId()) return;

    var editor = state.editor;
    if (!editor) return;

    if (op && typeof op === 'object') {
      var type = op.type;
      if (type === 'insert' && op.text != null && op.index != null) {
        if (typeof editor.replaceSelection === 'function') {
          editor.replaceSelection(op.text);
        } else {
          var idx = Math.max(0, Math.min(op.index, (editor.innerText || editor.textContent || '').length));
          var cur = editor.innerText || editor.textContent || '';
          editor.textContent = cur.substring(0, idx) + op.text + cur.substring(idx);
        }
      } else if (type === 'delete' && op.index != null && op.length != null) {
        var cur2 = editor.innerText || editor.textContent || '';
        var from = Math.max(0, Math.min(op.index, cur2.length));
        var to = Math.max(from, Math.min(from + op.length, cur2.length));
        if (typeof editor.getDoc === 'function' && typeof editor.getDoc().replaceRange === 'function') {
          editor.getDoc().replaceRange('', {from: from, to: to});
        } else {
          editor.textContent = cur2.substring(0, from) + cur2.substring(to);
        }
      } else if (type === 'replace' && op.index != null && op.length != null && op.text != null) {
        var cur3 = editor.innerText || editor.textContent || '';
        var from2 = Math.max(0, Math.min(op.index, cur3.length));
        var to2 = Math.max(from2, Math.min(from2 + op.length, cur3.length));
        if (typeof editor.getDoc === 'function' && typeof editor.getDoc().replaceRange === 'function') {
          editor.getDoc().replaceRange(op.text, {from: from2, to: to2});
        } else {
          editor.textContent = cur3.substring(0, from2) + op.text + cur3.substring(to2);
        }
      } else if (type === 'content' && op.content != null) {
        editor.textContent = op.content;
      }
    }

    state.ignoreInput = true;
    updateLineNumbers();
    applySyntaxHighlighting();
    updateCursorPosition();
    state.ignoreInput = false;

    var statusEl = $(MODAL_ID + "-status");
    if (statusEl) {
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
  }

  function handleRemoteSync(artifactIdOrContent, snapshot) {
    if (state.closed) return;
    var fullContent = null;
    if (snapshot && snapshot.payload) {
      fullContent = snapshot.payload.content || '';
    } else if (snapshot && snapshot.source) {
      try { var data = typeof snapshot.source === 'string' ? JSON.parse(snapshot.source) : snapshot.source; fullContent = data.content || ''; } catch (e) { fullContent = ''; }
    } else if (typeof artifactIdOrContent === 'string') {
      fullContent = artifactIdOrContent;
      if (snapshot && snapshot.id) {
        if (String(snapshot.id) !== String(state.artifactId)) return;
      }
    }
    if (fullContent === null) return;

    var editor = state.editor;
    if (!editor) return;

    state.ignoreInput = true;
    if (typeof editor.setValue === 'function') {
      editor.setValue(fullContent);
    } else {
      editor.textContent = fullContent;
    }
    state.ignoreInput = false;

    updateLineNumbers();
    applySyntaxHighlighting();
    updateCursorPosition();
    updateStatusBar();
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
