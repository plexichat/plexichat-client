/**
 * Document map (outline navigation) for PlexiScribe.
 *
 * Reuses toc.js's heading extraction and markup, but presents the headings as
 * a dockable sidebar that tracks the current position and can jump to any
 * heading. Kept self-contained so the ribbon action can drive it without
 * adding another cross-section hook to the manager.
 */
import { buildTocHtml, extractHeadings } from './toc.js';
import { applyOutlineRovingTabindex } from './outline-roving-tabindex.js';

const PANEL_ID = 'plexiscribe-outline-panel';

let activeIndex = -1;
let headings = [];
// The ribbon "Document map" trigger sits far from the docked side panel in
// DOM order. renderOutline() moves focus into the panel's Close control, so
// dismissing it used to remove the focused node and drop focus to <body>.
// Remember the opener on open and hand focus back on every close path.
let panelOpener = null;

function rememberPanelOpener() {
    const active = typeof document.activeElement !== 'undefined' ? document.activeElement : null;
    const existing = document.getElementById(PANEL_ID);
    // A re-render triggered from inside an open panel must not adopt its
    // about-to-be-removed Close control as the opener; keep the real trigger.
    if (existing && existing.contains(active)) return;
    if (!active || active === document.body || active === document.documentElement ||
        typeof active.focus !== 'function') {
        panelOpener = null;
        return;
    }
    panelOpener = active;
}

function removeOutlinePanel() {
    const panel = document.getElementById(PANEL_ID);
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    activeIndex = -1;
}

function editorRoot() {
    return document.querySelector('.plexiscribe-editor');
}

function pageContainer() {
    return document.querySelector('.plexiscribe-page-container');
}

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function headingNodes() {
    const editor = editorRoot();
    return editor ? Array.from(editor.querySelectorAll('h1,h2,h3,h4,h5,h6')) : [];
}

/** Extract headings, giving each DOM heading a stable id to navigate to. */
export function collectOutline() {
    const editor = editorRoot();
    if (!editor) return [];
    const found = extractHeadings(editor.innerHTML);
    const nodes = headingNodes();
    found.forEach((heading, i) => {
        const node = nodes[i];
        if (node && !node.id) node.id = heading.id;
        if (node) node.setAttribute('tabindex', '-1');
    });
    return found;
}

function escapeSelector(value) {
    return String(value).replace(/["\\]/g, '\\$&');
}

/**
 * Build an id -> element index from the CURRENT editor subtree in one pass.
 *
 * syncOutline() runs on every caret move / scroll and used to issue one full
 * `editor.querySelector('[id="..."]')` per heading (N DOM scans per event on
 * a long document). Resolving through this index makes the pass O(nodes +
 * headings). The index is local to the calling event and never cached at
 * module scope, so swapping the editor/document cannot leave a stale node in
 * the lookup. Keys are the raw id text, so no heading id is interpolated into
 * a selector at all, and the first node wins on duplicate ids — the same
 * document-order result querySelector gave.
 */
function buildHeadingIndex(editor) {
    const byId = new Map();
    if (!editor || typeof editor.querySelectorAll !== 'function') return byId;
    const nodes = editor.querySelectorAll('[id]');
    for (let i = 0; i < nodes.length; i++) {
        const id = nodes[i].id;
        if (id && !byId.has(id)) byId.set(id, nodes[i]);
    }
    return byId;
}

function setActive(index, scroll) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const rows = panel.querySelectorAll('.plexiscribe-toc-row');
    rows.forEach((row, i) => {
        row.classList.toggle('active', i === index);
        if (i === index) row.setAttribute('aria-current', 'location');
        else row.removeAttribute('aria-current');
    });
    // The active row is the group's only Tab stop; keep it that way when a
    // caret move / navigation re-runs setActive over the rebuilt rows.
    applyOutlineRovingTabindex(Array.from(rows), index);
    activeIndex = index;
    if (!scroll || !headings[index]) return;
    const editor = editorRoot();
    if (!editor) return;
    const target = editor.querySelector('[id="' + escapeSelector(headings[index].id) + '"]');
    if (!target) return;
    if (typeof target.scrollIntoView === 'function') {
        // A CSS @media rule cannot override a JS scroll behavior option. Fall
        // back to an instant jump for reduced-motion users; everyone else keeps
        // the smooth scroll.
        const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
        target.scrollIntoView({ behavior, block: 'start' });
    } else if (pageContainer()) {
        pageContainer().scrollTop = Math.max(0, target.offsetTop - 24);
    }
    if (typeof target.focus === 'function') target.focus({ preventScroll: true });
}

/** Move the outline selection to the next/previous heading. */
export function navigateOutline(direction) {
    if (!headings.length) return null;
    if (activeIndex < 0) activeIndex = direction > 0 ? -1 : 0;
    const next = (activeIndex + direction + headings.length) % headings.length;
    setActive(next, true);
    return headings[next];
}

/** Highlight the heading nearest the current caret or scroll position. */
export function syncOutline() {
    if (!document.getElementById(PANEL_ID)) return;
    const editor = editorRoot();
    if (!editor || !headings.length) return;
    const sel = window.getSelection && window.getSelection();
    let node = sel && sel.anchorNode;
    if (node && node.nodeType === 3) node = node.parentNode;
    const current = node && node.closest ? node.closest('h1,h2,h3,h4,h5,h6') : null;
    if (current && current.id) {
        const idx = headings.findIndex((h) => h.id === current.id);
        if (idx >= 0) { setActive(idx, false); return; }
    }
    const top = pageContainer() ? pageContainer().scrollTop : editor.scrollTop || 0;
    const byId = buildHeadingIndex(editor);
    let best = 0;
    headings.forEach((h, i) => {
        const el = byId.get(String(h.id));
        if (el && el.offsetTop <= top + 32) best = i;
    });
    setActive(best, false);
}

export function closeOutline() {
    removeOutlinePanel();
    const opener = panelOpener;
    panelOpener = null;
    if (opener && document.contains(opener) && typeof opener.focus === 'function') {
        opener.focus();
    }
}

export function renderOutline() {
    rememberPanelOpener();
    // Remove the old markup without invoking closeOutline()'s focus handoff:
    // the opener was just captured and should only receive focus on dismissal.
    removeOutlinePanel();
    headings = collectOutline();
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'plexiscribe-outline-panel';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Document map');

    const head = document.createElement('div');
    head.className = 'plexiscribe-outline-head';
    const title = document.createElement('h3');
    title.textContent = 'Document map';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn';
    close.setAttribute('aria-label', 'Close document map');
    close.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
    close.addEventListener('click', closeOutline);
    head.append(title, close);
    panel.appendChild(head);

    const list = document.createElement('div');
    list.className = 'plexiscribe-outline-list';
    if (!headings.length) {
        const empty = document.createElement('p');
        empty.className = 'plexiscribe-outline-empty';
        empty.textContent = 'No headings yet. Apply a Heading style to build an outline.';
        list.appendChild(empty);
    } else {
        list.innerHTML = buildTocHtml(headings);
        const rows = Array.from(list.querySelectorAll('.plexiscribe-toc-row'));
        // A re-render used to leave every heading row in the tab order (or,
        // if all were demoted, none). Derive the sole tab stop from the
        // active index so exactly one row survives the rebuild.
        applyOutlineRovingTabindex(rows, activeIndex);
        rows.forEach((row, i) => {
            row.setAttribute('role', 'button');
            row.setAttribute('aria-label', 'Jump to ' + headings[i].text);
            const go = (event) => {
                if (event && typeof event.preventDefault === 'function') event.preventDefault();
                setActive(i, true);
            };
            row.addEventListener('click', go);
            row.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); go(); }
            });
        });
    }
    panel.appendChild(list);

    const nav = document.createElement('div');
    nav.className = 'plexiscribe-outline-nav';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ribbon-btn';
    prev.textContent = 'Previous';
    prev.addEventListener('click', () => navigateOutline(-1));
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ribbon-btn';
    next.textContent = 'Next';
    next.addEventListener('click', () => navigateOutline(1));
    nav.append(prev, next);
    panel.appendChild(nav);

    const host = pageContainer() || document.body;
    host.appendChild(panel);
    if (headings.length) setActive(0, false);
    // The "Document map" ribbon button that opens this side panel lives
    // outside it in DOM order, so focus used to stay on the trigger and
    // keyboard users could neither reach the outline rows nor dismiss the
    // panel without a long Tab tour. Land focus on the Close control on
    // open so the panel is immediately navigable and dismissible.
    if (close && typeof close.focus === 'function') close.focus();
    return panel;
}

export function toggleOutline() {
    if (document.getElementById(PANEL_ID)) {
        closeOutline();
        return null;
    }
    return renderOutline();
}
