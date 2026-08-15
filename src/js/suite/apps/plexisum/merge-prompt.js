/**
 * PlexiSum reconnect merge prompt.
 *
 * When a workbook that was edited offline (and auto-saved as a *linked* draft)
 * is opened live again, the launcher shows a banner offering to merge the
 * pending local edits back to the server, or to discard them. The DOM/decision
 * logic lives here so it can be unit-tested without pulling in the launcher.
 */

/** A draft prompts a merge only when it is linked to a server workbook. */
export function shouldPromptForDraft(draft) {
    return Boolean(draft && draft.bytes && draft.linked);
}

/**
 * Render the merge-prompt banner.
 *
 * @param {{draft: Object, onMerge?: Function, onReview?: Function, onDiscard?: Function}} [options]
 * @returns {HTMLElement} a ``.plexisuite-merge-prompt`` section
 */
export function renderMergePrompt({ draft, onMerge, onReview, onDiscard } = {}) {
    const section = document.createElement('section');
    section.className = 'plexisuite-merge-prompt';
    section.setAttribute('aria-label', 'Merge pending local edits');

    const copy = document.createElement('p');
    copy.className = 'plexisuite-merge-prompt-copy';
    copy.textContent = `“${draft?.title || 'This workbook'}” has unsaved local edits from when you were offline. Merge them back to the server, review them locally, or discard them.`;

    const actions = document.createElement('div');
    actions.className = 'plexisuite-merge-prompt-actions';

    const merge = document.createElement('button');
    merge.type = 'button';
    merge.className = 'btn btn-primary btn-sm';
    merge.textContent = 'Merge edits to server';
    merge.setAttribute('aria-label', 'Merge local edits to the server workbook');
    merge.addEventListener('click', () => onMerge?.());
    actions.appendChild(merge);

    const review = document.createElement('button');
    review.type = 'button';
    review.className = 'btn btn-secondary btn-sm';
    review.textContent = 'Review locally';
    review.setAttribute('aria-label', 'Open the local draft to review before merging');
    review.addEventListener('click', () => onReview?.());
    actions.appendChild(review);

    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'btn btn-secondary btn-sm';
    discard.textContent = 'Discard';
    discard.setAttribute('aria-label', 'Discard the pending local edits');
    discard.addEventListener('click', () => onDiscard?.());
    actions.appendChild(discard);

    section.append(copy, actions);
    return section;
}
