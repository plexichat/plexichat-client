/** Invite-link copy affordance with honest, scoped feedback. */

import { copyToClipboard } from '../ui/clipboard.js';

/**
 * i18n-aware user-facing copy strings. A translation catalog may be installed
 * at runtime; without one the English fallback keeps the original wording.
 */
function inviteText(key, fallback) {
    const translate = globalThis.window?.i18n?.t;
    if (typeof translate === 'function') {
        const value = translate(`invite.copy.${key}`);
        if (typeof value === 'string' && value) return value;
    }
    return fallback;
}

/**
 * Wire the Invite modal's Copy button to its read-only link field.
 *
 * Feedback state is scoped to this button instance, so a re-render (including
 * an in-tab account switch) can never inherit a pending reset timer from
 * another invite or account. The write goes through the shared helper, which
 * awaits the clipboard and reports the real outcome instead of claiming
 * success for a rejected copy.
 */
export function wireInviteCopy(button, input) {
    if (!button || !input) return;

    // The label flip ("Copy" -> "Copied!") is the inline confirmation.
    // Expose it as a polite live announcement so screen-reader users get
    // the same feedback sighted users see. aria-live keeps the native
    // button role intact; aria-atomic announces the whole new label.
    button.setAttribute('aria-live', 'polite');
    button.setAttribute('aria-atomic', 'true');
    const idleLabel = button.textContent || inviteText('copy', 'Copy');
    let resetTimer = null;
    button.addEventListener('click', () => {
        void copyToClipboard(
            input.value,
            inviteText('copied', 'Invite link copied!'),
            inviteText('copyFailed', 'Could not copy invite link - select it manually'),
        ).then((copied) => {
            if (!copied) return;
            button.textContent = inviteText('copiedLabel', 'Copied!');
            if (resetTimer) clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
                button.textContent = idleLabel;
                resetTimer = null;
            }, 1200);
        });
    });
}
