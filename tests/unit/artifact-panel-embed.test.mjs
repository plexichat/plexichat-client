import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

const { ArtifactPanel } = await import('../../src/js/artifact-panel.js');

test('createPanel mounts a floating modal to body by default', () => {
    const rec = ArtifactPanel.createPanel({
        modalId: 'float-test',
        title: 'Doc',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
    });
    assert.ok(rec);
    const el = document.getElementById('float-test');
    assert.ok(el);
    assert.ok(el.classList.contains('artifact-panel'));
    assert.ok(el.classList.contains('hidden'), 'floating panels start hidden');
    assert.equal(el.getAttribute('aria-hidden'), 'true');
    assert.equal(el.parentNode, document.body);
    assert.ok(el.querySelector('.artifact-panel-header'), 'floating panels keep their header');
});

test('createPanel with attachTo embeds the panel inline', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const rec = ArtifactPanel.createPanel({
        modalId: 'embed-test',
        title: 'Doc',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
        attachTo: host,
    });
    const el = document.getElementById('embed-test');
    assert.ok(el);
    assert.ok(el.classList.contains('artifact-panel-embedded'), 'embedded panels carry the embedded class');
    assert.ok(!el.classList.contains('hidden'), 'embedded panels are visible immediately');
    assert.equal(el.getAttribute('aria-hidden'), 'false');
    assert.equal(el.parentNode, host, 'embedded panels mount in the host container');
    assert.equal(rec.embedded, true);
    assert.ok(el.querySelector('.artifact-panel-body'), 'body renders');
});

test('embedded panels ignore minimize/maximize', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    ArtifactPanel.createPanel({
        modalId: 'embed-mode-test',
        title: 'Doc',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
        attachTo: host,
    });
    ArtifactPanel.minimizePanel('embed-mode-test');
    assert.equal(ArtifactPanel.isMinimized('embed-mode-test'), false);
    ArtifactPanel.maximizePanel('embed-mode-test');
    assert.equal(ArtifactPanel.isMaximized('embed-mode-test'), false);
});

test('re-opening an existing panel as embedded re-homes it into the host', () => {
    // First open it as a floating modal.
    ArtifactPanel.createPanel({ modalId: 'rehome-test', title: 'Doc', icon: 'ph-cube', contentHtml: '<p>hi</p>' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const rec = ArtifactPanel.createPanel({
        modalId: 'rehome-test',
        title: 'Doc',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
        attachTo: host,
    });
    const el = document.getElementById('rehome-test');
    assert.equal(el.parentNode, host, 'existing panel is moved into the host');
    assert.ok(el.classList.contains('artifact-panel-embedded'));
    assert.ok(!el.classList.contains('hidden'));
    assert.equal(rec.embedded, true);
});

test('closePanel triggers the onClose lifecycle callback', () => {
    let closed = 0;
    ArtifactPanel.createPanel({
        modalId: 'close-test',
        title: 'Doc',
        icon: 'ph-cube',
        contentHtml: '<p>hi</p>',
        onClose: () => { closed += 1; },
    });
    ArtifactPanel.closePanel('close-test');
    assert.equal(closed, 1, 'onClose fires exactly once on close');
});
