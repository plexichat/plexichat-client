/**
 * Settings Account Module - Data Export
 *
 * A guided, self-explanatory export experience. A data export (GDPR
 * right-to-portability) is a multi-step, privacy-sensitive flow, so the UI
 * now explains the lifecycle up front and shows where each request is in that
 * lifecycle instead of dumping a status string.
 *
 * @module settings/account/data-export
 */

import { announceDataExportStatus, clearDataExportStatus, syncDataExportLiveOwner } from './data-export-live-status.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';
import { formatSettingsDate } from '../date-format-cache.js';

// One poll loop at a time; re-entering the panel must not stack intervals.
let dataExportPollTimer = null;

const DATA_EXPORT_STATUS_LABELS = {
    pending: 'Requested',
    approved: 'Approved',
    generating: 'Generating',
    ready: 'Ready to download',
    downloaded: 'Downloaded',
    failed: 'Failed',
    cancelled: 'Cancelled',
    denied: 'Denied',
    expired: 'Expired',
};

/** Plain-language meaning of each status, shown under the badge. */
const DATA_EXPORT_STATUS_HELP = {
    pending: 'We received your request and an administrator will review it.',
    approved: 'An administrator approved your request; we are preparing the file.',
    generating: 'Your data is being packaged right now. This can take a few minutes.',
    ready: 'Your export is ready. Download it before it expires.',
    downloaded: 'You already downloaded this export. You can fetch it again until it expires.',
    failed: 'Something went wrong while building your export. Please request a new one.',
    cancelled: 'This request was cancelled.',
    denied: 'An administrator denied this request.',
    expired: 'This export link expired. Request a fresh export to download again.',
};

/** The ordered lifecycle used to render the progress timeline. */
const DATA_EXPORT_LIFECYCLE = ['pending', 'approved', 'generating', 'ready', 'downloaded'];

/**
 * Formats bytes to human readable string
 * @param {number|null} bytes
 * @returns {string}
 */
function dataExportFormatBytes(bytes) {
    if (bytes == null || isNaN(bytes)) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Formats Unix timestamp to locale string
 * @param {number|null} unixSeconds
 * @returns {string}
 */
function dataExportFormatDate(unixSeconds) {
    if (!unixSeconds) return '—';
    try {
        return formatSettingsDate(new Date(unixSeconds * 1000));
    } catch {
        return '—';
    }
}

/**
 * Human "time left" string from a Unix-seconds expiry.
 * @param {number|null} unixSeconds
 * @returns {string}
 */
function dataExportTimeLeft(unixSeconds) {
    if (!unixSeconds) return '';
    const remainingMs = unixSeconds * 1000 - Date.now();
    if (remainingMs <= 0) return 'expired';
    const totalMinutes = Math.floor(remainingMs / 60000);
    if (totalMinutes < 60) return `${totalMinutes} min left`;
    const hours = Math.floor(totalMinutes / 60);
    if (hours < 24) return `${hours} hr ${totalMinutes % 60} min left`;
    const days = Math.floor(hours / 24);
    return `${days} day${days === 1 ? '' : 's'} left`;
}

/**
 * Saves a blob as a file download
 * @param {Blob} blob
 * @param {string} filename
 */
function dataExportSaveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);
}

/**
 * Build the explanatory intro panel shown above the export list. Kept as a
 * function so it can be re-rendered if needed and unit-tested in isolation.
 * @returns {HTMLElement}
 */
function renderDataExportIntro() {
    const wrap = document.createElement('div');
    wrap.className = 'data-export-intro';

    const title = document.createElement('h3');
    title.textContent = 'Your data export';
    wrap.appendChild(title);

    const body = document.createElement('p');
    body.className = 'data-export-intro-copy';
    body.textContent =
        'A data export packages everything PlexiChat holds about your account — ' +
        'messages, profile, settings, connections and more — into a single file ' +
        'you can download. It is generated on request, reviewed by an administrator, ' +
        'and available for a limited time.';
    wrap.appendChild(body);

    const steps = document.createElement('ol');
    steps.className = 'data-export-steps';
    const stepText = [
        'Request an export (confirm with your password).',
        'An administrator reviews the request.',
        'We generate your file (a few minutes).',
        'Download it from this page before it expires.',
    ];
    for (const text of stepText) {
        const li = document.createElement('li');
        li.textContent = text;
        steps.appendChild(li);
    }
    wrap.appendChild(steps);

    const note = document.createElement('p');
    note.className = 'data-export-intro-note';
    note.textContent =
        'Exports are private to you. You will be asked for your password to ' +
        'protect against someone else requesting your data.';
    wrap.appendChild(note);

    return wrap;
}

/**
 * Build the per-request lifecycle timeline. Highlights the current step and
 * greys out steps not yet reached.
 * @param {Object} req
 * @returns {HTMLElement}
 */
function renderDataExportTimeline(req) {
    const statusKey = (req.status || 'pending').toLowerCase();
    const currentIndex = DATA_EXPORT_LIFECYCLE.indexOf(statusKey);
    const completed = ['downloaded', 'cancelled', 'denied', 'expired', 'failed'].includes(statusKey);

    const timeline = document.createElement('ol');
    timeline.className = 'data-export-timeline';
    timeline.setAttribute('aria-label', 'Export progress');

    DATA_EXPORT_LIFECYCLE.forEach((step, index) => {
        const li = document.createElement('li');
        li.className = 'data-export-timeline-step';
        let state = 'upcoming';
        if (completed && (statusKey === 'downloaded' || step === 'downloaded')) {
            state = step === 'downloaded' ? 'current' : 'done';
        } else if (currentIndex === -1) {
            state = 'upcoming';
        } else if (index < currentIndex) {
            state = 'done';
        } else if (index === currentIndex) {
            state = 'current';
        }
        li.dataset.state = state;
        li.textContent = DATA_EXPORT_STATUS_LABELS[step] || step;
        // The active pill is styled only via data-state, which assistive tech
        // never sees. Mark it current so the export's lifecycle position is
        // exposed as a state, not just a visual highlight.
        if (state === 'current') {
            li.setAttribute('aria-current', 'step');
        }
        timeline.appendChild(li);
    });
    return timeline;
}

/**
 * Sets up the data export functionality
 * @returns {Promise<void>}
 * @export
 */
export async function setupDataExport() {
    const requestBtn = document.getElementById('request-data-export-btn');
    const refreshBtn = document.getElementById('refresh-data-export-btn');
    const modal = document.getElementById('data-export-modal');
    const form = document.getElementById('data-export-form');
    const list = document.getElementById('data-export-list');
    const hint = document.getElementById('data-export-rate-limit-info');
    const error = document.getElementById('data-export-error');
    const introSlot = document.getElementById('data-export-intro');

    if (!requestBtn || !modal || !form || !list) return;

    // Route every dismissal path through closeModal so the opener gets focus
    // back instead of falling to <body>. openModal supplies dialog semantics,
    // initial focus and the Tab trap when the dialog is shown below.
    modal.querySelector('.modal-overlay')?.addEventListener('click', () => closeModal('data-export-modal'));
    modal.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal('data-export-modal')));

    if (introSlot) {
        introSlot.innerHTML = '';
        introSlot.appendChild(renderDataExportIntro());
    }

    async function refreshList() {
        if (!list) return;
        list.innerHTML = `<div class="data-export-hint">${renderMenuLoading('Loading your exports...')}</div>`;
        hint?.classList.remove('data-export-load-error');
        try {
            const result = await PlexiAPI.getDataExports();
            if (result?.error) {
                list.innerHTML = '';
                if (hint) {
                    hint.textContent = result.error.message || 'Failed to load exports.';
                    hint.classList.add('data-export-load-error');
                }
                return;
            }
            const requests = Array.isArray(result?.requests) ? result.requests : [];
            renderExports(requests);
            updateRateLimitHint(requests);
        } catch (err) {
            list.innerHTML = '';
            if (hint) {
                hint.textContent = 'Failed to load exports.';
                hint.classList.add('data-export-load-error');
            }
            console.error('Failed to refresh data exports:', err);
        }
    }

    function updateRateLimitHint(requests) {
        if (!hint) return;
        hint.classList.remove('data-export-load-error');
        const nowSec = Math.floor(Date.now() / 1000);
        const oneDayAgo = nowSec - 86400;
        const recent = requests.find(
            (r) => r.requested_at && r.requested_at >= oneDayAgo &&
                ['pending', 'approved', 'generating', 'ready', 'downloaded'].includes((r.status || '').toLowerCase()),
        );
        if (recent) {
            const remaining = recent.requested_at + 86400 - nowSec;
            if (remaining <= 0) {
                hint.textContent = 'You can request a new export now.';
            } else {
                const hours = Math.floor(remaining / 3600);
                const minutes = Math.floor((remaining % 3600) / 60);
                hint.textContent =
                    `You can request another export in about ${hours}h ${minutes}m ` +
                    '(one export per 24 hours).';
            }
        } else {
            hint.textContent = 'You can request a new export whenever you like.';
        }
    }

    function renderExports(requests) {
        list.innerHTML = '';
        if (!requests.length) {
            const empty = document.createElement('div');
            empty.className = 'data-export-hint';
            empty.textContent = 'No exports yet. Request one to download all of your PlexiChat data.';
            list.appendChild(empty);
            return;
        }
        for (const req of requests) {
            list.appendChild(renderExportItem(req));
        }
    }

    function renderExportItem(req) {
        const item = document.createElement('div');
        item.className = 'data-export-item';
        item.dataset.requestId = String(req.id);

        const header = document.createElement('div');
        header.className = 'data-export-item-header';

        const title = document.createElement('strong');
        title.textContent = `Export #${req.id} · ${(req.format || 'json').toUpperCase()}`;
        header.appendChild(title);

        const statusKey = (req.status || 'pending').toLowerCase();
        const status = document.createElement('span');
        status.className = `data-export-status ${statusKey}`;
        status.textContent = DATA_EXPORT_STATUS_LABELS[statusKey] || statusKey;
        header.appendChild(status);
        item.appendChild(header);

        const help = document.createElement('p');
        help.className = 'data-export-item-help';
        help.textContent = DATA_EXPORT_STATUS_HELP[statusKey] || '';
        item.appendChild(help);

        const meta = document.createElement('div');
        meta.className = 'data-export-item-meta';
        meta.appendChild(makeSmall(`Requested: ${dataExportFormatDate(req.requested_at)}`));
        if (req.completed_at) {
            meta.appendChild(makeSmall(`Completed: ${dataExportFormatDate(req.completed_at)}`));
        }
        if (req.expires_at && ['ready', 'downloaded'].includes(statusKey)) {
            const expires = makeSmall(`Expires: ${dataExportFormatDate(req.expires_at)} · ${dataExportTimeLeft(req.expires_at)}`);
            // This line repaints with a shorter "time left" on every refresh,
            // inside the polite #data-export-list live region. A ticking
            // due-time is an ARIA timer whose live value is opt-in: keep the
            // ticks out of announcements while the surrounding list still
            // announces the real status transitions.
            expires.className = 'data-export-expiry';
            expires.setAttribute('role', 'timer');
            expires.setAttribute('aria-live', 'off');
            meta.appendChild(expires);
        }
        if (req.file_size_bytes) {
            meta.appendChild(makeSmall(`Size: ${dataExportFormatBytes(req.file_size_bytes)}`));
        }
        item.appendChild(meta);

        if (['pending', 'approved', 'generating'].includes(statusKey)) {
            item.appendChild(renderDataExportTimeline(req));
        }

        const actions = document.createElement('div');
        actions.className = 'data-export-item-actions';

        if (statusKey === 'ready' || statusKey === 'downloaded') {
            const dl = document.createElement('button');
            dl.className = 'btn btn-primary btn-small';
            dl.disabled = statusKey !== 'ready' && statusKey !== 'downloaded';
            dl.textContent = statusKey === 'ready' ? 'Download' : 'Download again';
            dl.addEventListener('click', () => handleDownload(req, dl));
            actions.appendChild(dl);
        }

        if (['pending', 'approved', 'generating'].includes(statusKey)) {
            const cancel = document.createElement('button');
            cancel.className = 'btn btn-secondary btn-small';
            cancel.textContent = 'Cancel request';
            cancel.addEventListener('click', () => handleCancel(req));
            actions.appendChild(cancel);
        }

        if (statusKey === 'failed' || statusKey === 'expired') {
            const again = document.createElement('button');
            again.className = 'btn btn-primary btn-small';
            again.textContent = 'Request a new export';
            again.addEventListener('click', () => {
                if (requestBtn) requestBtn.click();
            });
            actions.appendChild(again);
        }

        item.appendChild(actions);
        return item;
    }

    function makeSmall(text) {
        const el = document.createElement('small');
        el.textContent = text;
        return el;
    }

    async function handleDownload(req, button) {
        if (button) {
            button.disabled = true;
            const original = button.textContent;
            button.textContent = 'Preparing…';
            try {
                if (typeof showToast === 'function') window.showToast('Preparing your download…', 'info');
                const result = await PlexiAPI.downloadDataExport(req.id);
                if (result?.error) {
                    if (typeof showToast === 'function') {
                        window.showToast(result.error.message || 'Download failed', 'error');
                    }
                    return;
                }
                const filename = result.filename || `dsar_export_${req.id}.${req.format || 'json'}`;
                dataExportSaveBlob(result.blob, filename);
                if (typeof showToast === 'function') window.showToast('Download started', 'success');
                await refreshList();
            } catch (err) {
                console.error('Download failed:', err);
                if (typeof showToast === 'function') window.showToast('Download failed', 'error');
            } finally {
                if (button.isConnected) {
                    button.disabled = false;
                    button.textContent = original;
                }
            }
        } else {
            try {
                const result = await PlexiAPI.downloadDataExport(req.id);
                if (result?.error) {
                    if (typeof showToast === 'function') window.showToast(result.error.message || 'Download failed', 'error');
                    return;
                }
                const filename = result.filename || `dsar_export_${req.id}.${req.format || 'json'}`;
                dataExportSaveBlob(result.blob, filename);
                if (typeof showToast === 'function') window.showToast('Download started', 'success');
                await refreshList();
            } catch (err) {
                console.error('Download failed:', err);
                if (typeof showToast === 'function') window.showToast('Download failed', 'error');
            }
        }
    }

    async function handleCancel(req) {
        if (!confirm(`Cancel export request #${req.id}?`)) return;
        try {
            const result = await PlexiAPI.cancelDataExport(req.id);
            if (result?.error) {
                if (typeof showToast === 'function') {
                    window.showToast(result.error.message || 'Failed to cancel export', 'error');
                }
                return;
            }
            if (typeof showToast === 'function') window.showToast('Export cancelled', 'success');
            await refreshList();
        } catch (err) {
            console.error('Cancel failed:', err);
            if (typeof showToast === 'function') window.showToast('Cancel failed', 'error');
        }
    }

    requestBtn.addEventListener('click', () => {
        form.reset();
        // Reopening after a rejected attempt must not keep the password field
        // flagged invalid or described by the stale error copy; plain
        // textContent clearing leaves the field-level state behind.
        clearFieldError('data-export-password', 'data-export-error');
        if (error) error.textContent = '';
        openModal('data-export-modal');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        // Observe the export live region's owner at point of use; a same-tab
        // account switch clears a prior account's outcome even when the shared
        // reconciliation hook is unavailable. Reset any prior failure copy so
        // a repeated failed attempt is announced again rather than deduped.
        syncDataExportLiveOwner();
        clearDataExportStatus();
        // A retry must not keep the password flagged invalid or described by
        // a stale error from the previous failed attempt.
        clearFieldError('data-export-password', 'data-export-error');
        const password = document.getElementById('data-export-password')?.value;
        const format = document.getElementById('data-export-format')?.value || 'json';
        const submitBtn = form.querySelector('button[type="submit"]');
        const exportModal = document.getElementById('data-export-modal');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.dataset.originalText = 'Submit Request';
            submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting…';
            // A disabled button with a busy label is silent to assistive tech.
            // Sibling settings submit handlers expose aria-busy on the control
            // and its dialog region, clearing it on every completion path.
            submitBtn.setAttribute('aria-busy', 'true');
        }
        exportModal?.setAttribute?.('aria-busy', 'true');
        // The spinner lives inside a disabled button and is aria-hidden, so the
        // in-progress state is otherwise purely visual. Mirror it into the
        // polite live region so assistive tech knows the request is underway.
        announceDataExportStatus('Submitting export request…');
        if (error) error.textContent = '';

        try {
            const result = await PlexiAPI.requestDataExport(password, format);
            if (result?.error) {
                let msg = result.error.message || 'Failed to submit request';
                if (result.error.code === 429) {
                    msg = 'You can only request one export every 24 hours. Please try again later.';
                } else if (result.error.code === 403) {
                    msg = 'Incorrect password. Please try again.';
                }
                if (result.error.code === 403) {
                    // Wrong password is a field-level validation failure. The
                    // old code wrote straight to #data-export-error, leaving
                    // #data-export-password unflagged, undescribed and focused
                    // on Submit. Go through the shared helper so the error is
                    // linked + announced + focused; keep the polite mirror
                    // below for parity with the other async error paths.
                    flagFieldError('data-export-password', 'data-export-error', msg);
                } else {
                    if (error) error.textContent = msg;
                }
                // The visible error element has no live region; mirror the
                // same localizable copy into the persistent polite region so
                // assistive tech learns the request failed.
                announceDataExportStatus(msg);
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Submit Request';
                    submitBtn.removeAttribute('aria-busy');
                }
                exportModal?.removeAttribute?.('aria-busy');
                return;
            }
            if (typeof showToast === 'function') {
                window.showToast('Export requested. We will notify you when it is ready.', 'success');
            }
            closeModal('data-export-modal');
            await refreshList();
        } catch {
            if (error) error.textContent = 'Failed to submit request';
            announceDataExportStatus('Failed to submit request');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Request';
                submitBtn.removeAttribute('aria-busy');
            }
            exportModal?.removeAttribute?.('aria-busy');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Request';
                submitBtn.removeAttribute('aria-busy');
            }
            exportModal?.removeAttribute?.('aria-busy');
        }
    });

    if (refreshBtn) {
        refreshBtn.addEventListener('click', refreshList);
    }

    await refreshList();

    if (dataExportPollTimer) clearInterval(dataExportPollTimer);
    dataExportPollTimer = setInterval(async () => {
        const hasInProgress = list.querySelector(
            '.data-export-status.pending, .data-export-status.approved, .data-export-status.generating',
        );
        if (hasInProgress) {
            await refreshList();
        }
    }, 15000);
}

// Re-export helpers for potential external use
export {
    DATA_EXPORT_STATUS_LABELS,
    DATA_EXPORT_STATUS_HELP,
    DATA_EXPORT_LIFECYCLE,
    dataExportFormatBytes,
    dataExportFormatDate,
    dataExportTimeLeft,
    dataExportSaveBlob,
    renderDataExportIntro,
    renderDataExportTimeline,
};
