import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    renderMergePrompt,
    shouldPromptForDraft,
} = await import('../../src/js/suite/apps/plexisum/merge-prompt.js');

function fireClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('shouldPromptForDraft only prompts for linked drafts with bytes', () => {
    assert.equal(shouldPromptForDraft({ bytes: new Uint8Array([1]), linked: true }), true);
    assert.equal(shouldPromptForDraft({ bytes: new Uint8Array([1]), linked: false }), false, 'unlinked drafts never auto-prompt');
    assert.equal(shouldPromptForDraft({ bytes: null, linked: true }), false, 'no bytes means nothing to merge');
    assert.equal(shouldPromptForDraft(null), false);
    assert.equal(shouldPromptForDraft({}), false);
});

test('renderMergePrompt shows the draft title and three actions', () => {
    const prompt = renderMergePrompt({ draft: { title: 'Budget' } });
    assert.ok(prompt.classList.contains('plexisuite-merge-prompt'));
    assert.match(prompt.textContent, /Budget/);

    const labels = [...prompt.querySelectorAll('button')].map((button) => button.textContent.trim());
    assert.deepEqual(labels, ['Merge edits to server', 'Review locally', 'Discard']);
});

test('renderMergePrompt fires merge, review, and discard callbacks', () => {
    const calls = [];
    const prompt = renderMergePrompt({
        draft: { title: 'Budget' },
        onMerge: () => calls.push('merge'),
        onReview: () => calls.push('review'),
        onDiscard: () => calls.push('discard'),
    });
    const [merge, review, discard] = prompt.querySelectorAll('button');

    fireClick(merge);
    fireClick(review);
    fireClick(discard);
    assert.deepEqual(calls, ['merge', 'review', 'discard']);
});
