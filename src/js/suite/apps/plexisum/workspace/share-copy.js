/** PlexiSum share-link copy affordance with honest outcome feedback. */

import { copyToClipboard } from '../../../../ui/clipboard.js';

/**
 * i18n-aware user-facing copy strings. A translation catalog may be installed
 * at runtime; without one the English fallback keeps the original wording.
 */
function sumShareText(key, fallback) {
    const translate = globalThis.window?.i18n?.t;
    if (typeof translate === 'function') {
        const value = translate(`plexisum.share.${key}`);
        if (typeof value === 'string' && value) return value;
    }
    return fallback;
}

/**
 * Build the share-link copy button. The feedback timer is scoped to this
 * button instance, so a re-render (including an in-tab account switch) can
 * never inherit a pending reset from another link or account.
 */
export function createShareLinkCopyButton(linkUrl) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-secondary btn-sm plexisum-link-action';
    const idleLabel = sumShareText('copy', 'Copy link');
    copy.textContent = idleLabel;
    // The label flip ("Copy link" -> "Copied!") is the inline
    // confirmation. Expose it as a polite live announcement so screen-reader
    // users get the same feedback sighted users see. aria-live keeps the
    // native button role intact; aria-atomic announces the whole new label.
    copy.setAttribute('aria-live', 'polite');
    copy.setAttribute('aria-atomic', 'true');
    let resetTimer = null;
    copy.addEventListener('click', () => {
        // Route through the shared helper: it awaits the write and reports the
        // real outcome instead of claiming success for a rejected copy.
        void copyToClipboard(
            linkUrl,
            sumShareText('copied', 'Share link copied to clipboard'),
            sumShareText('copyFailed', 'Could not copy link - select it manually'),
        ).then((copied) => {
            if (!copied) return;
            copy.textContent = sumShareText('copiedLabel', 'Copied!');
            if (resetTimer) clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
                copy.textContent = idleLabel;
                resetTimer = null;
            }, 1200);
        });
    });
    return copy;
}
