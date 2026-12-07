/**
 * Plexichat UI Utilities - Transcript export modal
 */

import { announceTranscriptStatus, syncTranscriptLiveOwner } from './transcript-live-status.js';

// One Enter-to-submit listener per modal body, replaced on every open so a
// reopened dialog never accumulates duplicate handlers.
const enterHandlers = new WeakMap();

/**
 * Show the transcript export modal for a channel.
 */
export function showTranscriptExportModal(channelId) {
    const modal = document.getElementById('export-transcript-modal');
    if (!modal) return;

    // Reset UI
    document.getElementById('export-progress')?.classList.add('hidden');
    document.getElementById('export-error')?.classList.add('hidden');
    document.getElementById('export-success')?.classList.add('hidden');
    document.getElementById('export-modal-actions')?.classList.remove('hidden');
    document.getElementById('export-format').value = 'html';
    document.getElementById('export-from-date').value = '';
    document.getElementById('export-to-date').value = '';

    // Set up submit handler
    const submitBtn = document.getElementById('export-submit-btn');
    const newBtn = submitBtn.cloneNode(true);
    submitBtn.parentNode.replaceChild(newBtn, submitBtn);
    newBtn.addEventListener('click', submitExport);

    // This dialog is not a <form>, so Enter on the format/date controls would
    // otherwise do nothing. Route it to the same action as the Export button;
    // native buttons and links keep their own activation.
    const body = modal.querySelector('.modal-body');
    if (body) {
        const previous = enterHandlers.get(body);
        if (previous) body.removeEventListener('keydown', previous);
        const onEnter = (event) => {
            if (event.key !== 'Enter') return;
            if (event.target.closest('button, a[href]')) return;
            event.preventDefault();
            submitExport();
        };
        enterHandlers.set(body, onEnter);
        body.addEventListener('keydown', onEnter);
    }

    async function submitExport() {
        // Observe the export live region's owner at point of use; a same-tab
        // account switch clears a prior account's outcome even when the shared
        // reconciliation hook is unavailable.
        syncTranscriptLiveOwner();

        const format = document.getElementById('export-format').value;
        const fromDate = document.getElementById('export-from-date').value || null;
        const toDate = document.getElementById('export-to-date').value || null;

        document.getElementById('export-progress').classList.remove('hidden');
        document.getElementById('export-error').classList.add('hidden');
        document.getElementById('export-success').classList.add('hidden');
        document.getElementById('export-modal-actions').classList.add('hidden');
        // The progress copy is only revealed via a class toggle; mirror it so
        // assistive tech learns an export was requested at all.
        announceTranscriptStatus('Generating export, please wait...');

        try {
            const params = { format };
            if (fromDate) params.from_date = new Date(fromDate).toISOString();
            if (toDate) params.to_date = new Date(toDate + 'T23:59:59').toISOString();

            const result = await PlexiAPI.requestTranscriptExport(channelId, params);
            if (result.error) {
                const message = result.error.message || 'Export failed';
                document.getElementById('export-error').textContent = message;
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
                announceTranscriptStatus(message);
                return;
            }

            if (result.status === 'ready' && result.file_url) {
                const downloadLink = document.getElementById('export-download-link');
                downloadLink.href = PlexiAPI.baseUrl + result.file_url;
                downloadLink.textContent = `Download (${result.message_count} messages)`;
                document.getElementById('export-success').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');

                let outcome = `Export ready! ${downloadLink.textContent}`;

                // Surface a structured manifest of any artifact messages so the
                // export includes their type/title/recorded/transcript metadata.
                if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.serializeArtifactMessages) {
                    const channelMessages = (window.AppState?.messages && AppState.messages[channelId]) || [];
                    const artifactEntries = ArtifactsPane.serializeArtifactMessages(channelMessages);
                    const manifestEl = document.getElementById('export-artifact-manifest');
                    if (manifestEl) {
                        if (artifactEntries.length > 0) {
                            manifestEl.classList.remove('hidden');
                            manifestEl.textContent =
                                `${artifactEntries.length} artifact ${artifactEntries.length === 1 ? 'entry' : 'entries'} included (voice, whiteboard, upload, transcript).`;
                            outcome += ` ${manifestEl.textContent}`;
                        } else {
                            manifestEl.classList.add('hidden');
                        }
                    }
                }
                announceTranscriptStatus(outcome);
            } else if (result.status === 'failed') {
                const message = result.error || 'Export generation failed';
                document.getElementById('export-error').textContent = message;
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
                announceTranscriptStatus(message);
            }
        } catch (err) {
            let message = err && err.message ? err.message : 'Export failed';
            // Distinguish an aborted/timeout request from other errors
            if (err && (err.name === 'AbortError' || message.toLowerCase().includes('abort'))) {
                message = 'Export timed out. Try a smaller date range or fewer messages and retry.';
            }
            document.getElementById('export-error').textContent = message;
            document.getElementById('export-error').classList.remove('hidden');
            document.getElementById('export-progress').classList.add('hidden');
            document.getElementById('export-modal-actions').classList.remove('hidden');
            announceTranscriptStatus(message);
        }
    }

    window.openModal('export-transcript-modal');
}
