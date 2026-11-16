import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;

const proofing = await import('../../src/js/plexiscribe/proofing-panel.js');

function setup(html = '<p>teh teh</p>') {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = html;
    container.appendChild(editor);
    document.body.appendChild(container);
    const panel = proofing.openProofingPanel(editor);
    return { editor, panel };
}

test('groupIssues aggregates repeated words and keeps suggestions', () => {
    const grouped = proofing.groupIssues([
        { word: 'teh', suggestions: ['the'] },
        { word: 'teh', suggestions: ['the'] },
        { word: 'fo', suggestions: ['of'] },
    ]);
    assert.equal(grouped[0].word, 'teh');
    assert.equal(grouped[0].count, 2);
    assert.deepEqual(grouped[0].suggestions, ['the']);
    assert.equal(grouped[1].count, 1);
});

test('proofing panel highlights issues and exposes actionable suggestions', () => {
    const { editor, panel } = setup();
    assert.ok(panel);
    const state = proofing.getProofingState();
    assert.ok(state.occurrences >= 2);
    assert.ok(editor.querySelectorAll('span.plexiscribe-misspelled').length >= 2);
    assert.ok(panel.querySelector('.plexiscribe-proof-word').textContent.includes('teh'));
    const fix = panel.querySelector('.plexiscribe-proof-fix');
    assert.ok(fix, 'a suggested replacement is offered as a button');
    assert.match(fix.getAttribute('aria-label'), /Replace teh with/);
});

test('applying a suggestion edits the document and refreshes the panel', () => {
    const { editor, panel } = setup();
    const fix = panel.querySelector('.plexiscribe-proof-fix');
    const replacement = fix.textContent;
    fix.click();
    assert.ok(editor.textContent.includes(replacement));
    assert.ok(!editor.textContent.includes('teh'));
    assert.equal(editor.querySelectorAll('span.plexiscribe-misspelled[data-word="teh"]').length, 0);
});

test('next moves the current-occurrence marker', () => {
    setup();
    const first = document.querySelector('.plexiscribe-misspilled') ||
        document.querySelector('span.plexiscribe-misspelled');
    assert.ok(first.classList.contains('current'));
    const panel = document.getElementById('plexiscribe-proofing-panel');
    const next = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Next');
    next.click();
    const current = document.querySelectorAll('span.plexiscribe-misspelled.current');
    assert.equal(current.length, 1);
    assert.notEqual(current[0], first);
});

test('add to dictionary suppresses the word until the panel is closed', () => {
    setup();
    const panel = document.getElementById('plexiscribe-proofing-panel');
    const add = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === 'Add to dictionary');
    add.click();
    assert.ok(proofing.getProofingState().dictionary.includes('teh'));
    assert.equal(document.querySelectorAll('span.plexiscribe-misspelled[data-word="teh"]').length, 0);
    proofing.closeProofingPanel();
    assert.equal(document.getElementById('plexiscribe-proofing-panel'), null);
});
