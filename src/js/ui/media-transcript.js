/**
 * Per-media transcript affordance for video/audio message attachments.
 *
 * The client already ships a functional conversation transcript export:
 * ui/transcript.js::showTranscriptExportModal(channelId) backed by
 * POST /channels/:id/messages/export. There is no WebVTT track, caption URL
 * or per-attachment transcript endpoint anywhere in the client, so the only
 * honest client-only way to surface existing transcript data from a media
 * message is to open that export for the conversation the media lives in.
 *
 * Kept DOM-light and dependency-free so the markup and click wiring can be
 * regression-tested with scalar/attribute assertions only (no DOM deep-diff).
 */

export const MEDIA_TRANSCRIPT_BUTTON_CLASS = 'attachment-transcript-btn';

/** Labelled, icon-only control; ph-closed-captioning ships in phosphor.css. */
export function mediaTranscriptButtonMarkup() {
    return `<button type="button" class="${MEDIA_TRANSCRIPT_BUTTON_CLASS}" aria-label="Show transcript" title="Show transcript"><i class="ph ph-closed-captioning" aria-hidden="true"></i></button>`;
}

/**
 * Bind transcript controls inside a rendered message element.
 * `resolveChannelId` may be a value or a function; an empty id (stash media,
 * which has no conversation) makes activation a no-op instead of sending a
 * bogus /channels/undefined export request. Returns the number bound.
 */
export function bindMediaTranscriptButtons(root, resolveChannelId, openModal) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    let bound = 0;
    const buttons = Array.from(root.querySelectorAll(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`));
    for (const btn of buttons) {
        if (btn.getAttribute('data-transcript-bound') === '1') continue;
        btn.setAttribute('data-transcript-bound', '1');
        btn.addEventListener('click', (event) => {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
            const channelId = typeof resolveChannelId === 'function' ? resolveChannelId() : resolveChannelId;
            if (channelId === null || channelId === undefined || channelId === '') return;
            if (typeof openModal === 'function') openModal(channelId);
            else if (typeof window !== 'undefined'
                     && typeof window.showTranscriptExportModal === 'function') {
                window.showTranscriptExportModal(channelId);
            }
        });
        bound += 1;
    }
    return bound;
}
