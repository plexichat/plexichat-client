import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Attribute-level assertions only: no DOM deep-diff. A floating artifact
// panel is a modal dialog; re-homing the retained node into a Suite workspace
// turns it into an inline, non-modal panel and must clear aria-modal too.

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.DOMParser = win.DOMParser;

const { ArtifactPanel } = await import('../../src/js/artifact-panel.js');

function floating(id) {
    ArtifactPanel.createPanel({ modalId: id, title: 'Doc', contentHtml: '<p>hi</p>' });
    return document.getElementById(id);
}

test('a floating artifact panel is exposed as a modal dialog', () => {
    const el = floating('aria-modal-float');
    assert.equal(el.getAttribute('role'), 'dialog');
    assert.equal(el.getAttribute('aria-modal'), 'true');
});

test('re-homing a floating panel into a workspace clears aria-modal', () => {
    const before = floating('aria-modal-rehome');
    assert.equal(before.getAttribute('aria-modal'), 'true');

    const host = document.createElement('div');
    document.body.appendChild(host);
    ArtifactPanel.createPanel({
        modalId: 'aria-modal-rehome', title: 'Doc', contentHtml: '<p>hi</p>', attachTo: host,
    });

    const el = document.getElementById('aria-modal-rehome');
    assert.ok(el === before, 'the DOM node is retained, not rebuilt');
    assert.ok(el.parentNode === host, 'retained node moved inline');
    assert.ok(el.classList.contains('artifact-panel-embedded'));
    assert.equal(el.getAttribute('aria-modal'), 'false', 'inline panel is no longer modal');
});

test('a panel created directly in embedded mode is non-modal', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    ArtifactPanel.createPanel({
        modalId: 'aria-modal-embed', title: 'Doc', contentHtml: '<p>hi</p>', attachTo: host,
    });
    assert.equal(document.getElementById('aria-modal-embed').getAttribute('aria-modal'), 'false');
});
