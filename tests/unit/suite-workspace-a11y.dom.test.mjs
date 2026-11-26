/**
 * Screen-reader smoke test for every PlexiSuite workspace surface.
 *
 * A workspace that renders correctly can still be unusable with a screen
 * reader if an icon-only control has no accessible name, or if two widgets
 * share an id (which breaks aria-labelledby / aria-controls resolution). This
 * file builds the real DOM with happy-dom — no browser, no network — and walks
 * it with the same rules a screen reader would apply:
 *
 *   1. every enabled, visible interactive element has a non-empty accessible
 *      name from aria-label, aria-labelledby, title, or its text content;
 *   2. every id inside a workspace is unique.
 *
 * A placeholder is deliberately NOT an accessible name (see suite-a11y.test.mjs)
 * and hidden / aria-hidden subtrees are skipped.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

/** Each workspace gets its own Window so ids cannot leak between fixtures. */
function env() {
    const win = new Window({ url: 'http://localhost/' });
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
    globalThis.requestAnimationFrame = (callback) => callback();
    win.showToast = () => {};
    win.renderSpinner = () => win.document.createElement('div');
    win.escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
    return win;
}

env();

const { createWorkspaceSurface } = await import('../../src/js/suite/apps/plexisum/workspace/surface.js');
const { renderBoardWorkspace } = await import('../../src/js/suite/apps/plexiboard/workspace.js');
const { mountStashWorkspace } = await import('../../src/js/suite/apps/plexistash/workspace.js');
const { renderWorkspaceHeader } = await import('../../src/js/suite/shared/workspace-header.js');

const INTERACTIVE = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    '[tabindex]:not([tabindex="-1"])',
    '[role="button"]',
    '[role="link"]',
    '[role="menuitem"]',
    '[role="tab"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="combobox"]',
].join(',');

/** Accessible name in priority order, resolved against the element's document. */
function accessibleName(el) {
    const doc = el.ownerDocument;
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return label.trim();

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
        const name = labelledBy
            .split(/\s+/)
            .map((id) => doc.getElementById(id)?.textContent?.trim() || '')
            .join(' ')
            .trim();
        if (name) return name;
    }

    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();

    const text = el.textContent?.trim();
    if (text) return text;

    if (/^(submit|button|reset)$/i.test(el.getAttribute('type') || '')) {
        return (el.getAttribute('value') || '').trim();
    }
    return '';
}

function hiddenFromAT(el) {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return true;
    return Boolean(el.closest('[hidden], .hidden, [aria-hidden="true"]'));
}

function describe(el) {
    const id = el.id ? `#${el.id}` : '';
    const classes = typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).join('.')}`
        : '';
    return `${el.tagName.toLowerCase()}${id}${classes}`;
}

function audit(root) {
    const unnamed = [];
    for (const el of root.querySelectorAll(INTERACTIVE)) {
        if (hiddenFromAT(el)) continue;
        if (!accessibleName(el)) unnamed.push(describe(el));
    }
    const ids = [...root.querySelectorAll('[id]')].map((el) => el.id).filter(Boolean);
    const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
    return { unnamed, duplicateIds, controls: root.querySelectorAll(INTERACTIVE).length };
}

function fixtures() {
    const out = [];

    // 1. Static suite shell (rail, ribbon, breadcrumb, search, menus).
    const shellWindow = env();
    const html = fs.readFileSync(new URL('../../src/suite.html', import.meta.url), 'utf8');
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    assert.ok(body, 'suite.html must have a body');
    shellWindow.document.body.innerHTML = body[1];
    out.push(['PlexiSuite shell', shellWindow.document.body]);

    // 2. PlexiSum workbook chrome (toolbar, ribbon, format + formula bars, grid).
    env();
    const sumHost = document.createElement('div');
    document.body.appendChild(sumHost);
    const sum = createWorkspaceSurface(sumHost, {
        state: { title: 'Revenue', pinned: false, isTemplate: false, canEdit: true },
        api: {},
    });
    out.push(['PlexiSum workbook workspace', sum.root]);

    // 3. PlexiBoard route (header controls + canvas host).
    env();
    out.push(['PlexiBoard workspace', renderBoardWorkspace({
        board: { id: 7, title: 'Retro', status: 'live' },
        onBack: () => {},
        onShare: () => {},
    })]);

    // 4. PlexiStash item surface. Its metadata re-fetch is stubbed so the walk
    //    is deterministic and never touches the network.
    env();
    globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    const stashHost = document.createElement('div');
    document.body.appendChild(stashHost);
    mountStashWorkspace(stashHost, { id: '1', title: 'Notes', scope: 'personal' });
    out.push(['PlexiStash workspace', stashHost]);

    // 5-6. Scribe / Script headers (the shared artifact workspace chrome).
    for (const [app, icon] of [['PlexiScribe', 'notebook'], ['PlexiScript', 'code']]) {
        env();
        out.push([`${app} workspace header`, renderWorkspaceHeader({
            title: 'Untitled note',
            subtitle: 'No summary.',
            icon,
            chipLabel: app,
            badge: { text: 'draft', tone: 'warning' },
            onBack: () => {},
            actions: [{ label: 'Rename', icon: 'pencil-simple', onClick: () => {} }],
            exports: [{ id: 'pdf', label: 'PDF' }],
            onExport: () => {},
        })]);
    }

    return out;
}

const WORKSPACES = fixtures();

test('the smoke test actually walks every suite workspace', () => {
    assert.equal(WORKSPACES.length, 6);
    for (const [name, root] of WORKSPACES) {
        assert.ok(root?.querySelectorAll, `${name}: missing DOM root`);
        assert.ok(audit(root).controls > 0, `${name}: no interactive controls found — fixture is empty`);
    }
});

for (const [name, root] of WORKSPACES) {
    test(`${name}: every interactive control has an accessible name`, () => {
        assert.deepEqual(
            audit(root).unnamed,
            [],
            `${name}: icon-only/unlabelled controls found; add aria-label, title or text`,
        );
    });

    test(`${name}: no duplicate ids`, () => {
        assert.deepEqual(
            audit(root).duplicateIds,
            [],
            `${name}: duplicate ids break aria-labelledby/aria-controls resolution`,
        );
    });
}

test('the walkers reject synthetic violations (self-test)', () => {
    const doc = env().document;
    const root = doc.createElement('div');
    root.innerHTML = `
        <button></button>
        <button aria-label="Named">ok</button>
        <a href="/settings">Settings</a>
        <button id="dup">First</button>
        <span id="dup">Second</span>
        <button title="Titled"><i class="ph ph-gear"></i></button>
        <button aria-hidden="true"></button>
    `;
    const result = audit(root);
    assert.deepEqual(result.unnamed, ['button'], 'only the truly blank button is unnamed');
    assert.deepEqual(result.duplicateIds, ['dup']);
});
