// Audit beyond the password eyes / bot-token Reveal: the chat-header
// artifacts disclosure toggle (#artifacts-toggle-btn) is the same shape --
// a button whose announced state is synced by JS (syncToggleLabel writes
// aria-expanded + "Show artifacts"/"Hide artifacts" label+title from the
// pane's open state, and ArtifactsPane.init() paints it) -- but the SHIPPED
// markup in src/app.html carried no initial state paint at all:
// title="Artifacts", aria-label="Toggle artifacts pane", and no
// aria-expanded / aria-controls. The pane ships `hidden` (closed at rest),
// so from first paint -- before init runs, on a cached page, or with JS
// slow to load -- assistive tech got a generically named button with no
// expanded state for a disclosure whose target is right there in the page.
// Ship the closed-at-rest state syncToggleLabel() would paint (expanded=
// false, controls=#artifacts-pane, "Show artifacts" name/title) so the
// shipped markup and the sync path agree from the start.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.DOMParser = win.DOMParser;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();
globalThis.showToast = () => {};
win.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-init-aria', channel_type: 'text' },
    currentUser: { id: 'user-init-aria' },
    currentServer: null,
};
win.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    request: async () => ({ artifacts_whiteboard: { state: 'available' } }),
    getArtifacts: async () => ({ items: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;

// Deliberately mirrors the pre-fix shipped markup: no aria-expanded.
document.body.innerHTML =
    '<button type="button" id="artifacts-toggle-btn" title="Artifacts" aria-label="Toggle artifacts pane"><i class="ph ph-cube"></i></button>' +
    '<aside id="artifacts-pane" class="artifacts-pane hidden" aria-label="Artifacts">' +
    '<button id="artifacts-new-btn">New</button>' +
    '<button id="artifacts-close-btn" aria-label="Close artifacts pane">×</button>' +
    '<input id="artifacts-search" aria-label="Search artifacts" />' +
    '<button id="artifacts-search-clear" hidden>Clear</button>' +
    '<select id="artifacts-sort" aria-label="Sort artifacts"></select>' +
    '<div id="artifacts-type-filter" role="tablist"></div>' +
    '<div id="artifacts-capability-notice" class="hidden"></div>' +
    '<div id="artifacts-list"></div>' +
    '</aside>';

const { ArtifactsPane } = await import('../../src/js/artifacts.js');
ArtifactsPane.init();

const toggle = () => document.getElementById('artifacts-toggle-btn');

test('init paints the closed-at-rest sync state onto bare shipped-style markup', () => {
    assert.equal(toggle().getAttribute('aria-expanded'), 'false', 'masked initial state is announced as collapsed');
    assert.equal(toggle().getAttribute('aria-label'), 'Show artifacts', 'initial name offers to show the hidden pane');
    assert.equal(toggle().title, 'Show artifacts');
});

test('toggle click still flips the painted state to expanded/Hide', () => {
    toggle().dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(toggle().getAttribute('aria-expanded'), 'true', 'expanded while the pane is open');
    assert.equal(toggle().getAttribute('aria-label'), 'Hide artifacts');
    toggle().dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(toggle().getAttribute('aria-expanded'), 'false', 'collapsed again once closed');
    assert.equal(toggle().getAttribute('aria-label'), 'Show artifacts');
});

test('shipped app.html artifacts toggle carries the closed-at-rest paint', () => {
    const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
    const tag = html.match(/<button[^>]*id="artifacts-toggle-btn"[^>]*>/)?.[0] ?? '';
    assert.ok(tag, 'artifacts-toggle-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="false"/, 'closed pane ships its collapsed state');
    assert.match(tag, /aria-controls="artifacts-pane"/, 'disclosure names the pane it controls');
    assert.match(tag, /aria-label="Show artifacts"/, 'initial name matches syncToggleLabel closed state');
    assert.match(tag, /title="Show artifacts"/, 'initial title matches syncToggleLabel closed state');
});

test('shipped artifacts pane starts hidden (the state the painted false describes)', () => {
    const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
    const tag = html.match(/<aside[^>]*id="artifacts-pane"[^>]*>/)?.[0] ?? '';
    assert.ok(tag, 'artifacts-pane exists in shipped app.html');
    assert.match(tag, /class="[^"]*\bhidden\b/, 'pane is closed at rest, so aria-expanded=false is truthful');
});
