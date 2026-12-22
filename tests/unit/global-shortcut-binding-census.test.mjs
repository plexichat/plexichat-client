/**
 * Global keyboard-binding census.
 *
 * Keyboard shortcuts are registered all over the client: the chat shell, the
 * suite shell, every modal family, editors, pickers and app workspaces. A
 * handler attached to `document` runs no matter where focus is, so two of them
 * can silently claim the same chord -- the sheet strip's Ctrl+H was shadowed by
 * the PlexiSum registry's search-and-replace, and an Escape press in a stacked
 * dialog used to dismiss two layers.
 *
 * This census lists every document/window-level keydown registration in
 * `src/js` with the scope that owns it and the chords it claims. It fails when:
 *   - a global keydown registration is added, moved or removed without being
 *     re-classified here (count per file is exact);
 *   - a chord gains an owner (SHARED_CHORD_LIMITS pins the current owner count,
 *     so a new duplicate must be reviewed and arbitrated);
 *   - a handler that claims Escape does not declare how it is arbitrated
 *     (stacked, scoped to its own focus-managed surface, or a pinned debt);
 *   - a modal-scoped Escape owner stops deferring to the central modal stack.
 *
 * Element-scoped keydown handlers are deliberately out of scope: the event can
 * only reach them from inside their own subtree. The walk still counts every
 * registration so the global subset stays honest.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = fileURLToPath(new URL('../../src/js/', import.meta.url));
const GLOBAL_KEYDOWN = /\b(document|doc|window)\s*\.\s*addEventListener\(\s*['"]keydown['"]/g;
const ANY_KEYDOWN = /\.addEventListener\(\s*['"]keydown['"]/g;

function walk(dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (extname(full) === '.js') files.push(full);
    }
    return files;
}

function sourceOf(rel) {
    return readFileSync(join(SRC_ROOT, rel), 'utf8');
}

function countMatches(text, re) {
    return [...text.matchAll(new RegExp(re.source, 'g'))].length;
}

// ---------------------------------------------------------------------------
// The census. One row per document/window-level keydown registration.
//
// scope  - the surface that owns the handler.
// phase  - 'capture' or 'bubble' (dispatch order on the document node).
// keys   - canonical chords the handler acts on; [] means the handler is
//          dynamic (editor/menu code that resolves keys through its own state).
// escape - how an Escape claim is arbitrated:
//          'stack'  - participates in a shared topmost/layer stack (stack          names it)
//          'scoped' - only meaningful while its own focus-managed surface is open
//          'debt'   - known overlap, pinned below with a reason
// ---------------------------------------------------------------------------
const row = (id, file, scope, phase, keys, escape = null, extra = {}) => ({
    id, file, scope, phase, keys, escape, ...extra,
});

const GLOBAL_BINDINGS = [
    row('chat-shell-chords', 'app/listeners-shell.js', 'chat:shell', 'bubble', ['Ctrl+K', 'Ctrl+P']),
    row('artifact-editor-keys', 'artifact-editor.js', 'chat:artifact-editor', 'bubble', ['Ctrl+S', 'Escape'], 'scoped', { note: 'full-screen editor owns focus while open' }),
    row('artifact-detail-escape', 'artifacts.js', 'chat:artifacts', 'bubble', ['Escape'], 'debt', { note: 'closes its modal by id even when another modal is stacked above' }),
    row('artifacts-create-menu', 'artifacts.js', 'chat:artifacts', 'capture', ['Escape', 'ArrowUp', 'ArrowDown'], 'scoped', { note: 'menu mounted only while open' }),
    row('bookmarks-escape', 'features/bookmarks.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('forward-escape', 'features/forward.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('feature-chords', 'features/index.js', 'chat:shell', 'bubble', ['Ctrl+Shift+B', 'Ctrl+Shift+S', 'Ctrl+Shift+P']),
    row('onboarding-escape', 'features/onboarding.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('profile-escape', 'features/profile.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('push-escape', 'features/push.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('reminders-escape', 'features/reminders.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('report-escape', 'features/reports.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('audit-log-escape', 'features/reports.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('scheduled-escape', 'features/scheduled.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('thread-escape', 'features/thread.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('voice-tools-menu', 'features/voice/controls.js', 'chat:voice', 'bubble', ['Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'Home', 'End'], 'scoped', { note: 'menu is visible only while its own rows own focus' }),
    row('mobile-drawers-escape', 'mobile.js', 'chat:mobile-drawers', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('pdf-preview-escape', 'modules/messages/message-ui-dialogs.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('regex-tester-escape', 'modules/servers/parts/server-extras.js', 'chat:server-extras', 'bubble', ['Escape'], 'scoped', { note: 'tester is toggled directly and owns focus while shown' }),
    row('server-settings-escape', 'modules/servers/parts/server-settings-ui.js', 'chat:server-settings', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('notification-dropdown-escape', 'notifications.js', 'chat:notifications', 'bubble', ['Escape'], 'scoped', { note: 'dropdown only; outside-click also dismisses' }),
    row('plexiscribe-editor-escape', 'plexiscribe/modal-ui.js', 'chat:plexiscribe', 'bubble', ['Escape'], 'scoped', { note: 'full-screen editor surface; ribbon popovers are its children' }),
    row('plexiscribe-popover-escape', 'plexiscribe/toolbar/popovers.js', 'chat:plexiscribe', 'bubble', ['Escape'], 'scoped', { note: 'single popover at a time; armed only while mounted' }),
    row('plexiscript-completion-keys', 'plexiscript/intellisense-ux.js', 'chat:plexiscript', 'capture', [], 'scoped', { dynamic: true, note: 'completion popup resolves arrows/Enter/Escape/Tab' }),
    row('plexiscript-quick-open', 'plexiscript/quick-open-palette.js', 'chat:plexiscript', 'bubble', ['Ctrl+P'], 'scoped', { note: 'palette handles its own keys while open' }),
    row('plexiscript-run-completion-keys', 'plexiscript/runpanel.js', 'chat:plexiscript', 'capture', [], 'scoped', { dynamic: true, note: 'completion popup resolves arrows/Enter/Escape' }),
    row('settings-drawer-escape', 'settings-page.js', 'chat:settings-drawer', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('edit-modal-escape', 'settings/forms.js', 'chat:feature-fallback', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('stash-preview-keys', 'suite/apps/plexistash/viewer.js', 'suite:plexistash', 'capture', ['Escape'], 'stack', { stack: 'suite-overlay-layers' }),
    row('stash-preview-keys-2', 'suite/apps/plexistash/viewer.js', 'suite:plexistash', 'capture', ['Escape'], 'stack', { stack: 'suite-overlay-layers' }),
    row('formula-error-tooltip-escape', 'suite/apps/plexisum/formula-engine/error-explain.js', 'suite:plexisum', 'bubble', ['Escape'], 'scoped', { note: 'transient non-modal tooltip; dismissed on scroll/pointer-out' }),
    row('focus-trap-tab', 'suite/apps/plexisum/local-viewer/a11y.js', 'suite:plexisum', 'bubble', ['Tab'], 'stack', { stack: 'dialog-focus-trap' }),
    row('plexisum-registry', 'suite/apps/plexisum/local-viewer/shortcuts.js', 'suite:plexisum', 'capture', [], 'stack', { dynamic: true, stack: 'plexisum-registry', note: 'registry catalog (RIBBON_SHORTCUTS)' }),
    row('plexisum-undo-redo', 'suite/apps/plexisum/workspace.js', 'suite:plexisum', 'capture', ['Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+Y'], 'stack', { stack: 'plexisum-capture' }),
    row('workspace-header-menu-escape', 'suite/shared/workspace-header.js', 'suite:overlay', 'capture', ['Escape'], 'stack', { stack: 'suite-overlay-layers' }),
    row('suite-app-picker-escape', 'suite/shell.js', 'suite:shell', 'bubble', ['Escape'], 'stack', { stack: 'suite-overlay-layers' }),
    row('suite-help-shortcut', 'suite/shell.js', 'suite:shell', 'bubble', ['?']),
    row('suite-palette-shortcut', 'suite/shell.js', 'suite:shell', 'bubble', ['Ctrl+K']),
    row('suite-settings-menu-escape', 'suite/shell.js', 'suite:shell', 'bubble', ['Escape'], 'stack', { stack: 'suite-overlay-layers' }),
    row('chat-palette-tab', 'ui/command-palette.js', 'shared:palette', 'capture', ['Tab'], 'stack', { stack: 'palette-stack' }),
    row('context-menu-keys', 'ui/context-menu.js', 'shared:popover', 'bubble', ['Escape', 'Tab', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'printable'], 'stack', { stack: 'context-menu' }),
    row('dialog-stack-keys', 'ui/dialog-stack.js', 'shared:dialog', 'capture', ['Escape', 'Tab'], 'stack', { stack: 'dialog-stack' }),
    row('dialog-keys', 'ui/dialog.js', 'shared:dialog', 'capture', ['Escape', 'Tab'], 'stack', { stack: 'dialog-stack' }),
    row('modal-escape', 'ui/modal.js', 'chat:modal-stack', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('modal-tab', 'ui/modal.js', 'chat:modal-stack', 'bubble', ['Tab'], 'stack', { stack: 'modal-stack' }),
    row('palette-core-keys', 'ui/palette-core.js', 'shared:palette', 'capture', ['Ctrl+K', 'Escape'], 'stack', { stack: 'palette-stack' }),
    row('emoji-picker-escape', 'ui/pickers.js', 'shared:popover', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('sticker-picker-escape', 'ui/pickers.js', 'shared:popover', 'bubble', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('toast-dismiss-escape', 'ui/toast-dismiss.js', 'shared:toast', 'capture', ['Escape'], 'stack', { stack: 'modal-stack' }),
    row('tooltip-escape', 'ui/tooltip.js', 'shared:popover', 'bubble', ['Escape'], 'scoped', { note: 'tooltip is dismissed only while visible' }),
    row('voice-ptt', 'voice/ui.js', 'chat:voice', 'bubble', [], 'scoped', { dynamic: true, note: 'push-to-talk key is user-configurable' }),
    row('voice-participant-menu-escape', 'voice/ui.js', 'chat:voice', 'bubble', ['Escape'], 'scoped', { note: 'menu owns Escape while mounted' }),
    row('whiteboard-keys', 'whiteboard/lifecycle.js', 'chat:whiteboard', 'bubble', ['Escape', 'Delete', 'Backspace', 'Space', 'Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+D', 'Ctrl+G'], 'scoped', { note: 'full-screen board owns focus' }),
    row('whiteboard-keys-bridge', 'whiteboard/open-close.js', 'chat:whiteboard', 'bubble', [], 'scoped', { dynamic: true, note: 'delegates to the lifecycle onKeydown' }),
];

// One row per registration, so per-file counts are exact.
const EXPECTED_GLOBAL_COUNTS = GLOBAL_BINDINGS.reduce((counts, binding) => {
    counts.set(binding.file, (counts.get(binding.file) || 0) + 1);
    return counts;
}, new Map());

// Pinned owner counts for every chord with more than one owner. A new handler
// that reuses an existing chord changes one of these numbers and fails the
// census until the overlap is reviewed and arbitrated. Filled from the table
// below; Escape is the dismissal key every layer participates in.
const SHARED_CHORD_LIMITS = new Map([
    ['Escape', { max: 40, why: 'dismissal key: every open layer listens while visible, arbitrated per scope' }],
    ['Tab', { max: 7, why: 'each trap is bounded by its own dialog stack' }],
    ['ArrowUp', { max: 3, why: 'menus/grids own arrows only while focused' }],
    ['ArrowDown', { max: 3, why: 'menus/grids own arrows only while focused' }],
    ['ArrowLeft', { max: 2, why: 'menu roving' }],
    ['ArrowRight', { max: 2, why: 'menu roving' }],
    ['Home', { max: 2, why: 'menu roving' }],
    ['End', { max: 2, why: 'menu roving' }],
    ['Enter', { max: 1, why: 'context menu activation' }],
    ['Space', { max: 2, why: 'context menu activation + whiteboard pan' }],
    ['Ctrl+K', { max: 3, why: 'chat search, suite palette and shared palette live in different documents' }],
    ['Ctrl+P', { max: 2, why: 'chat pinned messages and PlexiScript quick open live in different documents' }],
    ['Ctrl+Z', { max: 2, why: 'PlexiSum capture undo and whiteboard undo live in different surfaces' }],
    ['Ctrl+D', { max: 1, why: 'sheet tab duplicate' }],
    ['Ctrl+G', { max: 1, why: 'whiteboard group' }],
    ['Ctrl+S', { max: 1, why: 'artifact editor save' }],
    ['Ctrl+Shift+Z', { max: 2, why: 'PlexiSum redo and whiteboard redo live in different surfaces' }],
    ['Ctrl+Y', { max: 1, why: 'PlexiSum redo alias' }],
]);

// Owner count per Escape arbitration stack. A new handler joining a stack
// changes the count and fails until it is confirmed as a real layer.
const ESCAPE_STACK_LIMITS = new Map([
    ['modal-stack', 19],
    ['suite-overlay-layers', 5],
    ['dialog-stack', 2],
    ['dialog-focus-trap', 1],
    ['plexisum-registry', 1],
    ['plexisum-capture', 1],
    ['palette-stack', 1],
    ['context-menu', 1],
]);

// Escape owners that are known to overlap without an arbitration yet. Pinned
// with a reason so the debt is visible and cannot silently grow.
const KNOWN_ESCAPE_DEBT = new Map([
    ['artifact-detail-escape', 'closes its modal by id even when another modal is stacked above it'],
]);

// Chat modals that route through the central modal stack must defer their own
// Escape listener to it once it is bound (ui/modal.js owns the topmost modal).
const MODAL_STACK_DEFERRALS = [
    'features/bookmarks.js',
    'features/forward.js',
    'features/onboarding.js',
    'features/profile.js',
    'features/push.js',
    'features/reminders.js',
    'features/reports.js',
    'features/scheduled.js',
    'features/thread.js',
    'modules/messages/message-ui-dialogs.js',
    'modules/servers/parts/server-settings-ui.js',
    'settings/forms.js',
];

test('every global keydown registration is classified in the census', () => {
    const actual = new Map();
    for (const file of walk(SRC_ROOT)) {
        const rel = file.slice(SRC_ROOT.length).split('\\').join('/');
        const text = readFileSync(file, 'utf8');
        const count = countMatches(text, GLOBAL_KEYDOWN);
        if (count) actual.set(rel, count);
    }

    const unclassified = [];
    for (const [file, count] of actual) {
        const expected = EXPECTED_GLOBAL_COUNTS.get(file) || 0;
        if (expected !== count) unclassified.push(`${file}: ${count} in source, ${expected} in census`);
    }
    for (const file of EXPECTED_GLOBAL_COUNTS.keys()) {
        if (!actual.has(file)) unclassified.push(`${file}: listed in census but no registration in source`);
    }
    assert.deepEqual(unclassified, [],
        'classify every document/window keydown registration in GLOBAL_BINDINGS');
});

test('the census covers the whole keydown surface, not just the global subset', () => {
    let all = 0;
    let global = 0;
    for (const file of walk(SRC_ROOT)) {
        const text = readFileSync(file, 'utf8');
        all += countMatches(text, ANY_KEYDOWN);
        global += countMatches(text, GLOBAL_KEYDOWN);
    }
    assert.equal(global, GLOBAL_BINDINGS.length,
        'one census row per global registration');
    assert.ok(all > global,
        'element-scoped handlers exist and stay bounded by their own subtree');
});

test('binding ids are unique and every Escape claim declares its arbitration', () => {
    const ids = new Set();
    for (const binding of GLOBAL_BINDINGS) {
        assert.equal(ids.has(binding.id), false, `duplicate binding id: ${binding.id}`);
        ids.add(binding.id);
        assert.ok(binding.scope, `${binding.id} needs a scope`);
        assert.ok(['capture', 'bubble'].includes(binding.phase), `${binding.id} needs a phase`);
        if (!binding.keys.includes('Escape') && binding.escape === null) continue;
        assert.ok(['stack', 'scoped', 'debt'].includes(binding.escape),
            `${binding.id} claims Escape but does not declare how it is arbitrated`);
        assert.ok(binding.note || binding.stack, `${binding.id} needs an arbitration note`);
        if (binding.escape === 'stack') assert.ok(binding.stack, `${binding.id} must name its stack`);
    }
});

test('each Escape arbitration stack keeps its pinned owner count', () => {
    const counts = new Map();
    for (const binding of GLOBAL_BINDINGS) {
        if (!binding.keys.includes('Escape') || binding.escape !== 'stack') continue;
        counts.set(binding.stack, (counts.get(binding.stack) || 0) + 1);
    }
    const problems = [];
    for (const [stack, count] of counts) {
        const limit = ESCAPE_STACK_LIMITS.get(stack);
        if (limit === undefined) problems.push(`${stack}: ${count} owners but no ESCAPE_STACK_LIMITS entry`);
        else if (count > limit) problems.push(`${stack}: ${count} owners exceeds pinned ${limit}`);
    }
    assert.deepEqual(problems, [],
        'a handler joined an Escape stack: confirm it is a real layer, not a duplicate');
});

test('known Escape debt is exactly the pinned list', () => {
    const declared = new Map(
        GLOBAL_BINDINGS
            .filter((binding) => binding.escape === 'debt')
            .map((binding) => [binding.id, binding.note || '']),
    );
    assert.deepEqual([...declared.keys()].sort(), [...KNOWN_ESCAPE_DEBT.keys()].sort(),
        'new unarbitrated Escape overlap: fix it or add it to KNOWN_ESCAPE_DEBT with a reason');
    for (const [id, reason] of declared) assert.ok(reason, `${id} debt needs a reason`);
});

test('shared chords keep their pinned owner counts', () => {
    const counts = new Map();
    for (const binding of GLOBAL_BINDINGS) {
        for (const key of new Set(binding.keys)) {
            counts.set(key, (counts.get(key) || 0) + 1);
        }
    }
    const problems = [];
    for (const [key, count] of counts) {
        if (count < 2) continue;
        const limit = SHARED_CHORD_LIMITS.get(key);
        if (!limit) problems.push(`${key}: ${count} owners but no SHARED_CHORD_LIMITS entry`);
        else if (count > limit.max) problems.push(`${key}: ${count} owners exceeds pinned ${limit.max} (${limit.why})`);
    }
    assert.deepEqual(problems, [],
        'a chord gained an owner: review the overlap and update SHARED_CHORD_LIMITS');
});

test('chat modals defer their local Escape listener to the central modal stack', () => {
    for (const file of MODAL_STACK_DEFERRALS) {
        assert.match(sourceOf(file), /modalCloseHandlersBound/,
            `${file} must defer to ui/modal.js once the central handlers are bound`);
    }
});
