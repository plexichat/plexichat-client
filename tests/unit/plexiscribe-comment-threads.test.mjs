import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');

function setup(comments = []) {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p data-block-id="b1">Anchor paragraph</p>';
    document.body.appendChild(editor);
    const state = {
        comments: comments.slice(),
        readOnly: false,
        editor: { element: editor },
        headerText: '',
        footerText: '',
        trackChanges: false,
        dirty: false,
    };
    const api = createAnnotations({
        MODAL_ID: 'plexiscribe-modal',
        state,
        $: (id) => document.getElementById(id),
        currentUserId: () => 'u1',
        currentUserName: () => 'Tester',
        persistSnapshot() {},
        formatTimestamp: (ts) => String(ts),
    });
    return { api, state, editor };
}

function seeded() {
    return [{
        id: 'c1',
        block_id: 'b1',
        author_id: 'u1',
        author_name: 'Tester',
        created_at: 1,
        body: 'First thought',
        resolved: false,
        replies: [],
    }];
}

test('addComment uses a real dialog instead of window.prompt', async () => {
    const { api, state } = setup();
    const pending = api.addComment();
    const form = document.querySelector('.pcx-dialog.plexiscribe-form-dialog form');
    assert.ok(form, 'composer dialog opened');
    assert.equal(document.querySelector('.pcx-dialog').getAttribute('role'), 'dialog');
    form.querySelector('[name="body"]').value = 'Please clarify this sentence.';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await pending;
    assert.equal(state.comments.length, 1);
    assert.equal(state.comments[0].body, 'Please clarify this sentence.');
    assert.deepEqual(state.comments[0].replies, []);
});

test('comment sidebar renders threads with reply and resolve actions', () => {
    const { api } = setup(seeded());
    api.renderComments();
    const panel = document.getElementById('plexiscribe-comments-panel');
    assert.ok(panel);
    assert.equal(panel.getAttribute('role'), 'complementary');
    const thread = panel.querySelector('[data-comment-id="c1"]');
    assert.ok(thread.querySelector('.plexiscribe-comment-body').textContent.includes('First thought'));
    assert.ok(thread.querySelector('.plexiscribe-comment-reply-btn'));
    assert.ok(thread.querySelector('.plexiscribe-comment-resolve'));
});

test('replying appends to the thread and renders the reply', () => {
    const { api, state } = setup(seeded());
    api.renderComments();
    const thread = document.querySelector('[data-comment-id="c1"]');
    thread.querySelector('.plexiscribe-comment-reply-btn').click();
    const input = thread.querySelector('.plexiscribe-comment-reply-input');
    assert.ok(input, 'reply composer revealed');
    input.value = 'Agreed — will fix.';
    thread.querySelector('.plexiscribe-comment-composer button').click();
    assert.equal(state.comments[0].replies.length, 1);
    assert.match(document.getElementById('plexiscribe-comments-panel').textContent, /Agreed/);
});

test('resolve toggles state and Go to text jumps to the anchor', () => {
    const { api, state, editor } = setup(seeded());
    api.renderComments();
    let scrolled = false;
    editor.querySelector('[data-block-id="b1"]').scrollIntoView = () => { scrolled = true; };
    const thread = document.querySelector('[data-comment-id="c1"]');
    thread.querySelector('.plexiscribe-comment-resolve').click();
    assert.equal(state.comments[0].resolved, true);
    assert.ok(document.querySelector('[data-comment-id="c1"]').classList.contains('resolved'));
    assert.equal(document.querySelector('.plexiscribe-comment-resolve').textContent, 'Reopen');
    document.querySelector('.plexiscribe-comment-jump').click();
    assert.ok(scrolled);
    assert.ok(editor.querySelector('[data-block-id="b1"]').classList.contains('plexiscribe-comment-anchor'));
});

test('comments module no longer calls window.prompt', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../src/js/plexiscribe/annotations.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /window\.prompt|\bprompt\(/);
});
