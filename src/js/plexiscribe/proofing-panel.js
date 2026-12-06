/**
 * Docked proofing panel for PlexiScribe.
 *
 * Unlike the old one-shot popover, this panel keeps misspellings highlighted
 * while it is open and offers real actions: apply a suggestion to one word or
 * all occurrences, ignore a word for the session, or add it to a personal
 * dictionary. It also steps through occurrences so long documents are usable.
 */
import { spellcheckText } from './spellcheck.js';
import { countDocument } from './proofing.js';
import { applyProofingRovingTabindex } from './proofing-roving-tabindex.js';

const PANEL_ID = 'plexiscribe-proofing-panel';
const ignoredWords = new Set();
const customDictionary = new Set();

let editorRef = null;
let issueSpans = [];
let issues = [];
let currentIndex = -1;

/** Group individual misspelling spans into one row per distinct word. */
export function groupIssues(spans) {
    const map = new Map();
    (spans || []).forEach((span) => {
        const key = String(span.word || '').toLowerCase();
        if (!map.has(key)) {
            map.set(key, { word: span.word, count: 0, suggestions: span.suggestions || [] });
        }
        map.get(key).count++;
    });
    return Array.from(map.values())
        .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

function isKnown(word) {
    const key = String(word || '').toLowerCase();
    return ignoredWords.has(key) || customDictionary.has(key);
}

function clearHighlights() {
    if (!editorRef) return;
    editorRef.querySelectorAll('span.plexiscribe-misspelled').forEach((span) => {
        const parent = span.parentNode;
        if (parent) {
            parent.replaceChild(document.createTextNode(span.textContent || ''), span);
            parent.normalize();
        }
    });
    issueSpans = [];
    currentIndex = -1;
}

function scan() {
    clearHighlights();
    if (!editorRef) return;
    const walker = document.createTreeWalker(editorRef, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) {
        if (node.parentElement && node.parentElement.classList.contains('plexiscribe-misspelled')) continue;
        if (node.textContent) nodes.push(node);
    }
    nodes.forEach((textNode) => {
        const text = textNode.textContent || '';
        const flagged = spellcheckText(text).filter((issue) => !isKnown(issue.word));
        if (!flagged.length) return;
        const fragment = document.createDocumentFragment();
        let cursor = 0;
        flagged.forEach((issue) => {
            if (issue.start > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, issue.start)));
            const span = document.createElement('span');
            span.className = 'plexiscribe-misspelled';
            span.textContent = text.slice(issue.start, issue.end);
            span.setAttribute('data-word', issue.word);
            // Spans start inert; the deduplicated pass below derives the one
            // tab stop from the active occurrence (the first on a fresh scan).
            span.tabIndex = -1;
            fragment.appendChild(span);
            issueSpans.push({ element: span, word: issue.word, suggestions: issue.suggestions || [] });
            cursor = issue.end;
        });
        if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
        textNode.parentNode.replaceChild(fragment, textNode);
    });
    issues = groupIssues(issueSpans);
    // Render path: a re-scan used to leave every occurrence in the tab order
    // (N stops) or, after a full clear, none. Derive the sole stop from the
    // active index so the rebuilt markup is keyboard-navigable immediately.
    applyProofingRovingTabindex(issueSpans.map((entry) => entry.element), currentIndex);
}

function setCurrent(index) {
    if (!issueSpans.length) return;
    currentIndex = (index + issueSpans.length) % issueSpans.length;
    issueSpans.forEach((entry, i) => entry.element.classList.toggle('current', i === currentIndex));
    // Selection path: moving the visual `current` flag must move the tab stop
    // with it, otherwise Tab still lands on the previously active occurrence.
    applyProofingRovingTabindex(issueSpans.map((entry) => entry.element), currentIndex);
    const active = issueSpans[currentIndex].element;
    if (active && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'nearest' });
    updateStatus();
}

function updateStatus() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const status = panel.querySelector('.plexiscribe-proof-status');
    if (!status) return;
    const total = issueSpans.length;
    const message = total
        ? (currentIndex + 1) + ' of ' + total + ' occurrences · ' + issues.length + ' distinct'
        : 'No issues found';
    status.textContent = message;
    status.setAttribute('aria-label', message);
}

function clearPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
}

function render() {
    clearPanel();
    scan();
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'plexiscribe-proofing-panel';
    panel.setAttribute('role', 'complementary');
    panel.setAttribute('aria-label', 'Proofing');

    const head = document.createElement('div');
    head.className = 'plexiscribe-proof-head';
    const title = document.createElement('h3');
    title.textContent = 'Proofing';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn';
    close.setAttribute('aria-label', 'Close proofing panel');
    close.innerHTML = '<i class="ph ph-x" aria-hidden="true"></i>';
    close.addEventListener('click', closeProofingPanel);
    head.append(title, close);
    panel.appendChild(head);

    const status = document.createElement('div');
    status.className = 'plexiscribe-proof-status';
    // The retained occurrence counter used to be visual-only: give it a named
    // status role and a polite live region so stepping through occurrences or
    // applying a fix announces instead of only repainting. updateStatus()
    // rewrites the name in lockstep on every update path.
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    panel.appendChild(status);

    const stats = document.createElement('div');
    stats.className = 'plexiscribe-proof-stats';
    const words = editorRef ? countDocument(editorRef.textContent || '').words : 0;
    stats.textContent = words + ' words checked';
    panel.appendChild(stats);

    const list = document.createElement('div');
    list.className = 'plexiscribe-proof-list';
    if (!issues.length) {
        const empty = document.createElement('p');
        empty.className = 'plexiscribe-proof-empty';
        empty.textContent = 'No spelling issues found.';
        list.appendChild(empty);
    } else {
        issues.forEach((issue) => {
            const row = document.createElement('div');
            row.className = 'plexiscribe-proof-row';

            const label = document.createElement('div');
            label.className = 'plexiscribe-proof-word';
            label.textContent = issue.word + ' (' + issue.count + ')';
            row.appendChild(label);

            const actions = document.createElement('div');
            actions.className = 'plexiscribe-proof-actions';
            (issue.suggestions || []).forEach((suggestion) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'plexiscribe-proof-fix';
                btn.textContent = suggestion;
                btn.setAttribute('aria-label', 'Replace ' + issue.word + ' with ' + suggestion);
                btn.addEventListener('click', () => replaceWord(issue.word, suggestion));
                actions.appendChild(btn);
            });
            const ignore = document.createElement('button');
            ignore.type = 'button';
            ignore.className = 'plexiscribe-proof-ignore';
            ignore.textContent = 'Ignore';
            ignore.addEventListener('click', () => ignoreWord(issue.word));
            actions.appendChild(ignore);
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'plexiscribe-proof-add';
            add.textContent = 'Add to dictionary';
            add.addEventListener('click', () => addToDictionary(issue.word));
            actions.appendChild(add);
            row.appendChild(actions);
            list.appendChild(row);
        });
    }
    panel.appendChild(list);

    const nav = document.createElement('div');
    nav.className = 'plexiscribe-proof-nav';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'ribbon-btn';
    prev.textContent = 'Previous';
    prev.addEventListener('click', () => setCurrent(currentIndex - 1));
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'ribbon-btn';
    next.textContent = 'Next';
    next.addEventListener('click', () => setCurrent(currentIndex + 1));
    nav.append(prev, next);
    panel.appendChild(nav);

    (editorRef.parentNode || document.body).appendChild(panel);
    if (issueSpans.length) setCurrent(0);
    else updateStatus();
    return panel;
}

function replaceWord(word, replacement) {
    const key = String(word || '').toLowerCase();
    issueSpans.forEach((entry) => {
        if (String(entry.word).toLowerCase() === key) entry.element.textContent = replacement;
    });
    render();
}

function ignoreWord(word) {
    ignoredWords.add(String(word || '').toLowerCase());
    render();
}

function addToDictionary(word) {
    customDictionary.add(String(word || '').toLowerCase());
    render();
}

export function openProofingPanel(editor) {
    if (document.getElementById(PANEL_ID)) {
        closeProofingPanel();
        return null;
    }
    editorRef = editor && (editor.element || editor) ? (editor.element || editor) : null;
    if (!editorRef) return null;
    const panel = render();
    // The ribbon Spell Check trigger sits far from the docked panel in DOM
    // order. A click-opened panel that leaves focus on the trigger strands
    // keyboard users with no way in (and no quick way to dismiss), so move
    // focus to the panel's first control on open. This lives in the opener,
    // not render(), so suggestion re-renders do not steal focus back.
    panel?.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus?.();
    return panel;
}

export function closeProofingPanel() {
    clearPanel();
    clearHighlights();
    editorRef = null;
}

export function getProofingState() {
    return {
        issues: issues.slice(),
        occurrences: issueSpans.length,
        currentIndex,
        ignored: Array.from(ignoredWords),
        dictionary: Array.from(customDictionary),
    };
}
