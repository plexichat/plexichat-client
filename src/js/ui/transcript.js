/**
 * Plexichat UI Utilities - Transcript export modal
 */

import { openModal } from './modal.js';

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
    newBtn.addEventListener('click', async () => {
        const format = document.getElementById('export-format').value;
        const fromDate = document.getElementById('export-from-date').value || null;
        const toDate = document.getElementById('export-to-date').value || null;

        document.getElementById('export-progress').classList.remove('hidden');
        document.getElementById('export-error').classList.add('hidden');
        document.getElementById('export-success').classList.add('hidden');
        document.getElementById('export-modal-actions').classList.add('hidden');

        try {
            const params = { format };
            if (fromDate) params.from_date = new Date(fromDate).toISOString();
            if (toDate) params.to_date = new Date(toDate + 'T23:59:59').toISOString();

            const result = await PlexiAPI.requestTranscriptExport(channelId, params);
            if (result.error) {
                document.getElementById('export-error').textContent = result.error.message || 'Export failed';
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
                return;
            }

            if (result.status === 'ready' && result.file_url) {
                const downloadLink = document.getElementById('export-download-link');
                downloadLink.href = PlexiAPI.baseUrl + result.file_url;
                downloadLink.textContent = `Download (${result.message_count} messages)`;
                document.getElementById('export-success').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');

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
                        } else {
                            manifestEl.classList.add('hidden');
                        }
                    }
                }
            } else if (result.status === 'failed') {
                document.getElementById('export-error').textContent = result.error || 'Export generation failed';
                document.getElementById('export-error').classList.remove('hidden');
                document.getElementById('export-progress').classList.add('hidden');
                document.getElementById('export-modal-actions').classList.remove('hidden');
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
        }
    });

    openModal('export-transcript-modal');
}
