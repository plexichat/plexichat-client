import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const outline = await import('../../src/js/plexiscribe/outline.js');

function setup() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'plexiscribe-page-container';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<h1>Introduction</h1><p>Intro text.</p><h2>Background</h2><p>More.</p><h2>Methods</h2><h3>Setup</h3>';
    container.appendChild(editor);
    document.body.appendChild(container);
    return { editor, container };
}

test('outline panel renders headings with hierarchy and stable ids', () => {
    setup();
    const panel = outline.toggleOutline();
    assert.ok(panel);
    assert.equal(panel.getAttribute('role'), 'complementary');
    const rows = panel.querySelectorAll('.plexiscribe-toc-row');
    assert.equal(rows.length, 4);
    assert.match(rows[0].textContent, /Introduction/);
    assert.ok(parseInt(rows[0].firstChild.style.paddingLeft || '0', 10) <
        parseInt(rows[3].firstChild.style.paddingLeft || '16', 10));
    document.querySelectorAll('.plexiscribe-editor h1, .plexiscribe-editor h2, .plexiscribe-editor h3')
        .forEach((h) => assert.ok(h.id, 'heading got a navigable id'));
});

test('clicking an outline row activates it and scrolls to the heading', () => {
    const { editor } = setup();
    const panel = outline.renderOutline();
    let scrolled = false;
    editor.querySelectorAll('h1,h2,h3').forEach((h) => {
        h.scrollIntoView = () => { scrolled = true; };
    });
    const rows = panel.querySelectorAll('.plexiscribe-toc-row');
    rows[2].click();
    assert.ok(scrolled, 'target heading was scrolled into view');
    assert.ok(rows[2].classList.contains('active'));
    assert.equal(rows[2].getAttribute('aria-current'), 'location');
});

test('navigateOutline moves between headings and wraps', () => {
    setup();
    outline.renderOutline();
    assert.match(outline.navigateOutline(1).text, /Background/);
    assert.match(outline.navigateOutline(1).text, /Methods/);
    assert.match(outline.navigateOutline(1).text, /Setup/);
    assert.match(outline.navigateOutline(1).text, /Introduction/);
    assert.match(outline.navigateOutline(-1).text, /Setup/);
});

test('toggle closes an open panel and an empty document degrades gracefully', () => {
    setup();
    outline.renderOutline();
    assert.equal(outline.toggleOutline(), null);
    assert.equal(document.getElementById('plexiscribe-outline-panel'), null);

    document.querySelector('.plexiscribe-editor').innerHTML = '<p>No headings here</p>';
    const panel = outline.renderOutline();
    assert.match(panel.textContent, /No headings/);
    assert.equal(outline.navigateOutline(1), null);
    outline.closeOutline();
});
