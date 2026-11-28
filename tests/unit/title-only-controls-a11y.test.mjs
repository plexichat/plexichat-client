// Regression: interactive controls whose only accessible name was a title
// tooltip now also expose aria-label (title retained for mouse hover).
// Scalar string assertions only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const CASES = [
  {
    "file": "src/js/app/attachments.js",
    "line": 90,
    "needle": "title=\"Remove attachment\" aria-label=\"${escapeAttribute(removeAttachmentLabel(file.name, file.size))}\""
  },
  {
    "file": "src/js/app/attachments.js",
    "line": 103,
    "needle": "title=\"Remove attachment\" aria-label=\"${escapeAttribute(removeAttachmentLabel(file.name, file.size))}\""
  },
  {
    "file": "src/js/friends/lists/requests.js",
    "line": 25,
    "needle": "title=\"Accept\" aria-label=\"Accept friend request from ${safeHtmlText(displayName)}\""
  },
  {
    "file": "src/js/friends/lists/requests.js",
    "line": 26,
    "needle": "title=\"Decline\" aria-label=\"Decline friend request from ${safeHtmlText(displayName)}\""
  },
  {
    "file": "src/js/modules/messages/message-renderer.js",
    "line": 687,
    "needle": "title=\"Report Image\" aria-label=\"Report Image\""
  },
  {
    "file": "src/js/modules/messages/message-renderer.js",
    "line": 688,
    "needle": "title=\"Download\" aria-label=\"Download\""
  },
  {
    "file": "src/js/modules/servers/channels.js",
    "line": 98,
    "needle": "title=\"Create Channel\" aria-label=\"Create Channel\""
  },
  {
    "file": "src/js/modules/servers/parts/server-list.js",
    "line": 540,
    "needle": "title=\"Create Channel\" aria-label=\"Create Channel\""
  },
  {
    "file": "src/js/modules/servers/parts/server-roles.js",
    "line": 412,
    "needle": "title=\"Edit role\" aria-label=\"Edit role\""
  },
  {
    "file": "src/js/modules/servers/parts/server-roles.js",
    "line": 415,
    "needle": "title=\"Delete role\" aria-label=\"Delete role\""
  },
  {
    "file": "src/js/modules/servers/parts/server-settings-data.js",
    "line": 134,
    "needle": "title=\"Copy emoji code\" aria-label=\"Copy emoji code\""
  },
  {
    "file": "src/js/modules/servers/parts/server-settings-data.js",
    "line": 137,
    "needle": "title=\"Delete emoji\" aria-label=\"Delete emoji\""
  },
  {
    "file": "src/js/modules/settings/settings-sessions.js",
    "line": 214,
    "needle": "title=\"Rename\" aria-label=\"Rename\""
  },
  {
    "file": "src/js/modules/settings/settings-sessions.js",
    "line": 215,
    "needle": "title=\"Remove\" aria-label=\"Remove\""
  },
  {
    "file": "src/js/plexiscribe/modal-ui.js",
    "line": 216,
    "needle": "title=\"Print\" aria-label=\"Print\""
  },
  {
    "file": "src/js/plexiscribe/modal-ui.js",
    "line": 217,
    "needle": "title=\"Close\" aria-label=\"Close\""
  },
  {
    "file": "src/js/plexiscript/findreplace.js",
    "line": 59,
    "needle": "title=\"Previous\" aria-label=\"Previous\""
  },
  {
    "file": "src/js/plexiscript/findreplace.js",
    "line": 60,
    "needle": "title=\"Next\" aria-label=\"Next\""
  },
  {
    "file": "src/js/plexiscript/findreplace.js",
    "line": 64,
    "needle": "title=\"Close\" aria-label=\"Close\""
  },
  {
    "file": "src/js/plexiscript/lifecycle.js",
    "line": 34,
    "needle": "title=\"Clear\" aria-label=\"Clear\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 66,
    "needle": "title=\"Undo (Ctrl+Z)\" aria-label=\"Undo (Ctrl+Z)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 67,
    "needle": "title=\"Redo (Ctrl+Shift+Z)\" aria-label=\"Redo (Ctrl+Shift+Z)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 70,
    "needle": "title=\"Language\" aria-label=\"Language\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 71,
    "needle": "title=\"Theme\" aria-label=\"Theme\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 74,
    "needle": "title=\"Save (Ctrl+S)\" aria-label=\"Save (Ctrl+S)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 75,
    "needle": "title=\"Download\" aria-label=\"Download\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 76,
    "needle": "title=\"Print\" aria-label=\"Print\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 79,
    "needle": "title=\"Line Numbers\" aria-label=\"Line Numbers\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 80,
    "needle": "title=\"Word Wrap\" aria-label=\"Word Wrap\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 81,
    "needle": "title=\"Minimap\" aria-label=\"Minimap\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 82,
    "needle": "title=\"Split editor\" aria-label=\"Split editor\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 85,
    "needle": "title=\"Find (Ctrl+F)\" aria-label=\"Find (Ctrl+F)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 86,
    "needle": "title=\"Replace (Ctrl+H)\" aria-label=\"Replace (Ctrl+H)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 89,
    "needle": "title=\"Run (sandboxed)\" aria-label=\"Run (sandboxed)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 90,
    "needle": "title=\"Debug with breakpoints\" aria-label=\"Debug with breakpoints\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 91,
    "needle": "title=\"Toggle breakpoint (F9)\" aria-label=\"Toggle breakpoint (F9)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 92,
    "needle": "title=\"Toggle terminal\" aria-label=\"Toggle terminal\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 95,
    "needle": "title=\"New file\" aria-label=\"New file\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 96,
    "needle": "title=\"Quick open (Ctrl+P)\" aria-label=\"Quick open (Ctrl+P)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 97,
    "needle": "title=\"Open file from disk\" aria-label=\"Open file from disk\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 98,
    "needle": "title=\"Open file from PlexiStash\" aria-label=\"Open file from PlexiStash\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 99,
    "needle": "title=\"Save to PlexiStash\" aria-label=\"Save to PlexiStash\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 100,
    "needle": "title=\"Commit (local version control)\" aria-label=\"Commit (local version control)\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 103,
    "needle": "title=\"Decrease font size\" aria-label=\"Decrease font size\""
  },
  {
    "file": "src/js/plexiscript/toolbar.js",
    "line": 105,
    "needle": "title=\"Increase font size\" aria-label=\"Increase font size\""
  },
  {
    "file": "src/js/settings/profile/index.js",
    "line": 86,
    "needle": "title=\"Move up\" aria-label=\"Move up\""
  },
  {
    "file": "src/js/settings/profile/index.js",
    "line": 87,
    "needle": "title=\"Move left\" aria-label=\"Move left\""
  },
  {
    "file": "src/js/settings/profile/index.js",
    "line": 88,
    "needle": "title=\"Move right\" aria-label=\"Move right\""
  },
  {
    "file": "src/js/settings/profile/index.js",
    "line": 89,
    "needle": "title=\"Move down\" aria-label=\"Move down\""
  },
  {
    "file": "src/js/voice/media.js",
    "line": 70,
    "needle": "title=\"Fullscreen Video\" aria-label=\"Fullscreen Video\""
  },
  {
    "file": "src/js/voice/media.js",
    "line": 73,
    "needle": "title=\"Disconnect\" aria-label=\"Disconnect\""
  },
  {
    "file": "src/js/websocket-dispatch.js",
    "line": 256,
    "needle": "title=\"Remove bookmark\" aria-label=\"Remove bookmark\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 69,
    "needle": "title=\"Pen\" aria-label=\"Pen\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 70,
    "needle": "title=\"Select / move / resize\" aria-label=\"Select / move / resize\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 71,
    "needle": "title=\"Connector\" aria-label=\"Connector\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 72,
    "needle": "title=\"Frame / section\" aria-label=\"Frame / section\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 73,
    "needle": "title=\"Undo\" aria-label=\"Undo\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 74,
    "needle": "title=\"Redo\" aria-label=\"Redo\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 75,
    "needle": "title=\"Clear\" aria-label=\"Clear\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 76,
    "needle": "title=\"Save snapshot\" aria-label=\"Save snapshot\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 77,
    "needle": "title=\"Export PNG\" aria-label=\"Export PNG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 78,
    "needle": "title=\"Export JPEG\" aria-label=\"Export JPEG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 79,
    "needle": "title=\"Export SVG\" aria-label=\"Export SVG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 80,
    "needle": "title=\"Print\" aria-label=\"Print\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 82,
    "needle": "title=\"Import .plexiboard\" aria-label=\"Import .plexiboard\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 83,
    "needle": "title=\"Templates\" aria-label=\"Templates\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 84,
    "needle": "title=\"Zoom out\" aria-label=\"Zoom out\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 86,
    "needle": "title=\"Zoom in\" aria-label=\"Zoom in\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 87,
    "needle": "title=\"Reset view\" aria-label=\"Reset view\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 93,
    "needle": "title=\"Group selection\" aria-label=\"Group selection\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 94,
    "needle": "title=\"Ungroup\" aria-label=\"Ungroup\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 96,
    "needle": "title=\"Align left\" aria-label=\"Align left\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 97,
    "needle": "title=\"Align center\" aria-label=\"Align center\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 98,
    "needle": "title=\"Align right\" aria-label=\"Align right\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 99,
    "needle": "title=\"Align top\" aria-label=\"Align top\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 100,
    "needle": "title=\"Align middle\" aria-label=\"Align middle\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 101,
    "needle": "title=\"Align bottom\" aria-label=\"Align bottom\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 103,
    "needle": "title=\"Distribute horizontally\" aria-label=\"Distribute horizontally\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 104,
    "needle": "title=\"Distribute vertically\" aria-label=\"Distribute vertically\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 106,
    "needle": "title=\"Duplicate (Ctrl+D)\" aria-label=\"Duplicate (Ctrl+D)\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 107,
    "needle": "title=\"Bring to front\" aria-label=\"Bring to front\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 108,
    "needle": "title=\"Send to back\" aria-label=\"Send to back\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 111,
    "needle": "title=\"Embed image\" aria-label=\"Embed image\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 112,
    "needle": "title=\"Toggle minimap\" aria-label=\"Toggle minimap\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 147,
    "needle": "title=\"Undo\" aria-label=\"Undo\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 148,
    "needle": "title=\"Redo\" aria-label=\"Redo\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 149,
    "needle": "title=\"Clear\" aria-label=\"Clear\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 150,
    "needle": "title=\"Save snapshot\" aria-label=\"Save snapshot\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 151,
    "needle": "title=\"Export PNG\" aria-label=\"Export PNG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 152,
    "needle": "title=\"Export JPEG\" aria-label=\"Export JPEG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 153,
    "needle": "title=\"Export SVG\" aria-label=\"Export SVG\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 154,
    "needle": "title=\"Print\" aria-label=\"Print\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 156,
    "needle": "title=\"Import .plexiboard\" aria-label=\"Import .plexiboard\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 157,
    "needle": "title=\"Templates\" aria-label=\"Templates\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 158,
    "needle": "title=\"Zoom out\" aria-label=\"Zoom out\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 160,
    "needle": "title=\"Zoom in\" aria-label=\"Zoom in\""
  },
  {
    "file": "src/js/whiteboard/lifecycle.js",
    "line": 161,
    "needle": "title=\"Reset view\" aria-label=\"Reset view\""
  },
  {
    "file": "src/js/plexiscribe/notes.js",
    "line": 377,
    "needle": "title=\"Go to reference\" aria-label=\"Go to reference\""
  },
  {
    "file": "src/js/plexiscribe/notes.js",
    "line": 378,
    "needle": "title=\"Delete note\" aria-label=\"Delete note\""
  },
  {
    "file": "src/js/modules/servers/parts/server-settings-ui.js",
    "line": 106,
    "needle": "title=\"Close settings\" aria-label=\"Close settings\""
  },
  {
    "file": "src/app.html",
    "line": 31,
    "needle": "title=\"Home - Direct Messages & Friends\"\n                        aria-label=\"Home - Direct Messages & Friends\""
  },
  {
    "file": "src/js/modules/servers/parts/server-list.js",
    "line": 203,
    "needle": "homeItem.setAttribute('aria-label', 'Home - Direct Messages & Friends');"
  },
  {
    "file": "src/js/modules/servers/server-ui.js",
    "line": 60,
    "needle": "homeItem.setAttribute('aria-label', 'Home - Direct Messages & Friends');"
  },
];
test('every previously title-only interactive control has aria-label and keeps title', () => {
  assert.ok(CASES.length > 0, 'regression cases exist');
  for (const c of CASES) {
    const src = readFileSync(new URL('../../' + c.file, import.meta.url), 'utf8');
    assert.equal(src.includes(c.needle), true, c.file+':'+c.line+' missing: '+c.needle);
  }
});
