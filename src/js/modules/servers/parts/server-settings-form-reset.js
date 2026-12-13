/**
 * Per-open reset of the reused server-settings sub-forms.
 *
 * The modal keeps its DOM across sessions, so a failed upload, webhook
 * create/test, bot request or AutoMod save in the previous visit leaves
 * aria-invalid flags, inline error text and outcome copy behind. Opening
 * the modal -- possibly for another server -- must clear them.
 */

import { clearFieldError } from '../../../app/form-field-errors.js';
import { resetAutomodEditor } from './server-automod.js';

export function resetServerSettingsFormState() {
    // The overview fields are only cleared on a fresh save too.
    document.getElementById('server-settings-error').textContent = '';
    clearFieldError('edit-server-name', 'server-settings-error');
    clearFieldError('edit-server-max-reactions', 'server-settings-error');
    // The reused modal keeps its hidden emoji/sticker pickers across
    // sessions: a failed upload in the previous visit flagged them
    // aria-invalid against their inline errors, and a fresh pick alone
    // would clear that -- reopening (possibly for another server) must
    // not resurface the stale message when the user returns to the tab.
    clearFieldError('emoji-upload-input', 'emoji-upload-error');
    clearFieldError('sticker-upload-input', 'sticker-upload-error');
    // Same stale-flag leak for the remaining flagged sub-forms of the
    // reused modal: webhook create/test and the bot-request form only
    // cleared on a fresh submit, and their tab loaders rebuild the
    // selects programmatically (no input/change to clear the flag).
    // The AutoMod editor likewise kept a failed save's flags -- and its
    // draft values -- across sessions; resetAutomodEditor clears all
    // three flagged fields and hides the editor.
    clearFieldError('webhook-channel-select', 'webhook-create-error');
    clearFieldError('webhook-name-input', 'webhook-create-error');
    clearFieldError('webhook-test-id', 'webhook-test-id-error');
    clearFieldError('webhook-test-token', 'webhook-test-token-error');
    clearFieldError('bot-request-app-select', 'bot-request-app-error');
    // The sibling status copy of those same sub-forms is written on every
    // attempt (bot-request-result takes error/could-not-determine/success
    // text; webhook-create-result takes the created text) and neither tab
    // loader clears it, so it resurfaced on reopen -- possibly for another
    // server -- even with the field flags above cleared.
    document.getElementById('webhook-create-result').textContent = '';
    document.getElementById('bot-request-result').textContent = '';
    resetAutomodEditor();
}
