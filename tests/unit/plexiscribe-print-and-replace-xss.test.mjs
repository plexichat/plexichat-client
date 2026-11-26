import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');
const { showFindReplace } = await import('../../src/js/plexiscribe/dialogs.js');

function makeAnnotations() {
    const state = { headerText: '', footerText: '', comments: [] };
    return createAnnotations({
        MODAL_ID: 'plexiscribe-modal', state,
        $: (id) => document.getElementById(id),
        currentUserId: () => 'u1', currentUserName: () => 'Tester',
        persistSnapshot() {}, formatTimestamp: (t) => String(t),
    });
}

test('cssContentFor cannot break out of a <style> element (print XSS)', () => {
    const api = makeAnnotations();
    const value = api.cssContentFor('</style><img src=x onerror=alert(1)>');
    assert.ok(value, 'produces a CSS value');
    assert.ok(!value.includes('</style'), 'no literal closing style tag');
    assert.ok(!value.includes('<'), 'no literal angle bracket survives');

    // Mirror printDocument(): the value is concatenated into a <style> element
    // written into a new window. A breakout would create a live <img> node.
    const holder = document.createElement('div');
    holder.innerHTML = '<style>@page{content:' + value + '}</style>';
    assert.equal(holder.querySelector('img'), null, 'no injected img element');
});

test('cssContentFor still maps page fields to CSS counters', () => {
    const api = makeAnnotations();
    const value = api.cssContentFor('Page {PAGE} of {PAGES}');
    assert.match(value, /counter\(page\)/);
    assert.match(value, /counter\(pages\)/);
});

test('replace-all writes the replacement as inert text, not markup', () => {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p>hello hello</p>';
    document.body.appendChild(editor);

    showFindReplace({ element: editor });
    document.getElementById('plexiscribe-find-input').value = 'hello';
    document.getElementById('plexiscribe-replace-input').value =
        '<img src=x onerror="window.__pwned=1">';
    document.getElementById('plexiscribe-replace-all').click();

    assert.equal(editor.querySelectorAll('img').length, 0, 'no injected img element');
    assert.equal(window.__pwned, undefined, 'no script execution');
    assert.match(editor.textContent, /<img src=x onerror/, 'replacement kept as literal text');
    assert.ok(!editor.textContent.includes('hello'), 'all matches replaced');
});
