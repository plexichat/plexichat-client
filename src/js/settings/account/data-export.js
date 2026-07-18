/**
 * Settings Account Module - Data Export
 * @module settings/account/data-export
 */

const DATA_EXPORT_STATUS_LABELS = {
    pending: 'Pending',
    approved: 'Approved',
    generating: 'Generating',
    ready: 'Ready',
    downloaded: 'Downloaded',
    failed: 'Failed',
    cancelled: 'Cancelled',
    denied: 'Denied',
    expired: 'Expired',
};

/**
 * Formats bytes to human readable string
 * @param {number|null} bytes - Bytes to format
 * @returns {string} Formatted string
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
 * @param {number|null} unixSeconds - Unix timestamp in seconds
 * @returns {string} Formatted date string
 */
function dataExportFormatDate(unixSeconds) {
    if (!unixSeconds) return '—';
    try {
        return new Date(unixSeconds * 1000).toLocaleString();
    } catch {
        return '—';
    }
}

/**
 * Saves a blob as a file download
 * @param {Blob} blob - Blob to save
 * @param {string} filename - Filename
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

    if (!requestBtn || !modal || !form || !list) return;

    async function refreshList() {
        if (!list) return;
        list.innerHTML = `<div class="data-export-hint">${renderMenuLoading('Loading exports...')}</div>`;
        try {
            const result = await PlexiAPI.getDataExports();
            if (result?.error) {
                list.innerHTML = '';
                if (hint) {
                    hint.textContent = result.error.message || 'Failed to load exports.';
                }
                return;
            }
            const requests = Array.isArray(result?.requests) ? result.requests : [];
            renderExports(requests);
            updateRateLimitHint(requests);
        } catch (err) {
            list.innerHTML = '';
            if (hint) hint.textContent = 'Failed to load exports.';
            console.error('Failed to refresh data exports:', err);
        }
    }

    function updateRateLimitHint(requests) {
        if (!hint) return;
        const nowSec = Math.floor(Date.now() / 1000);
        const oneDayAgo = nowSec - 86400;
        const recent = requests.find(
            (r) => r.requested_at && r.requested_at >= oneDayAgo &&
                ['pending', 'approved', 'generating', 'ready', 'downloaded'].includes(r.status),
        );
        if (recent) {
            const remaining = recent.requested_at + 86400 - nowSec;
            const hours = Math.floor(remaining / 3600);
            const minutes = Math.floor((remaining % 3600) / 60);
            hint.textContent =
                `You can request another export in ~${hours}h ${minutes}m (rate limit: 1 per 24 hours).`;
        } else {
            hint.textContent = 'You can request a new export at any time.';
        }
    }

    function renderExports(requests) {
        list.innerHTML = '';
        if (!requests.length) {
            const empty = document.createElement('div');
            empty.className = 'data-export-hint';
            empty.textContent = 'You have not requested any data exports yet.';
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

        const meta = document.createElement('div');
        meta.className = 'data-export-item-meta';

        const title = document.createElement('strong');
        title.textContent = `Export #${req.id} · ${(req.format || 'json').toUpperCase()}`;
        meta.appendChild(title);

        const status = document.createElement('span');
        const statusKey = (req.status || 'pending').toLowerCase();
        status.className = `data-export-status ${statusKey}`;
        status.textContent = DATA_EXPORT_STATUS_LABELS[statusKey] || statusKey;
        meta.appendChild(status);

        const requested = document.createElement('small');
        requested.textContent = `Requested: ${dataExportFormatDate(req.requested_at)}`;
        meta.appendChild(requested);

        if (req.completed_at) {
            const completed = document.createElement('small');
            completed.textContent = `Completed: ${dataExportFormatDate(req.completed_at)}`;
            meta.appendChild(completed);
        }
        if (req.expires_at && (statusKey === 'ready' || statusKey === 'downloaded')) {
            const expires = document.createElement('small');
            expires.textContent = `Expires: ${dataExportFormatDate(req.expires_at)}`;
            meta.appendChild(expires);
        }
        if (req.file_size_bytes) {
            const size = document.createElement('small');
            size.textContent = `Size: ${dataExportFormatBytes(req.file_size_bytes)}`;
            meta.appendChild(size);
        }

        item.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'data-export-item-actions';

        if (statusKey === 'ready' || statusKey === 'downloaded') {
            const dl = document.createElement('button');
            dl.className = 'btn btn-primary btn-small';
            dl.textContent = statusKey === 'ready' ? 'Download' : 'Download Again';
            dl.addEventListener('click', () => handleDownload(req));
            actions.appendChild(dl);
        }

        if (['pending', 'approved', 'generating'].includes(statusKey)) {
            const cancel = document.createElement('button');
            cancel.className = 'btn btn-secondary btn-small';
            cancel.textContent = 'Cancel';
            cancel.addEventListener('click', () => handleCancel(req));
            actions.appendChild(cancel);
        }

        item.appendChild(actions);
        return item;
    }

    async function handleDownload(req) {
        try {
            if (typeof showToast === 'function') {
                showToast('Preparing download…', 'info');
            }
            const result = await PlexiAPI.downloadDataExport(req.id);
            if (result?.error) {
                if (typeof showToast === 'function') {
                    showToast(
                        result.error.message || 'Download failed',
                        'error',
                    );
                }
                return;
            }
            const filename = result.filename || `dsar_export_${req.id}.${req.format || 'json'}`;
            dataExportSaveBlob(result.blob, filename);
            if (typeof showToast === 'function') {
                showToast('Download started', 'success');
            }
            await refreshList();
        } catch (err) {
            console.error('Download failed:', err);
            if (typeof showToast === 'function') {
                showToast('Download failed', 'error');
            }
        }
    }

    async function handleCancel(req) {
        if (!confirm(`Cancel export request #${req.id}?`)) return;
        try {
            const result = await PlexiAPI.cancelDataExport(req.id);
            if (result?.error) {
                if (typeof showToast === 'function') {
                    showToast(
                        result.error.message || 'Failed to cancel export',
                        'error',
                    );
                }
                return;
            }
            if (typeof showToast === 'function') {
                showToast('Export cancelled', 'success');
            }
            await refreshList();
        } catch (err) {
            console.error('Cancel failed:', err);
            if (typeof showToast === 'function') {
                showToast('Cancel failed', 'error');
            }
        }
    }

    requestBtn.addEventListener('click', () => {
        form.reset();
        if (error) error.textContent = '';
        modal.classList.remove('hidden');
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const password = document.getElementById('data-export-password').value;
        const format = document.getElementById('data-export-format').value || 'json';
        const submitBtn = form.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Submit Request';
        submitBtn.innerHTML = renderSpinner('sm') + ' Submitting…';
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
                if (error) error.textContent = msg;
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Request';
                return;
            }
            if (typeof showToast === 'function') {
                showToast(
                    'Data export requested. We will let you know when it is ready.',
                    'success',
                );
            }
            modal.classList.add('hidden');
            await refreshList();
        } catch {
            if (error) error.textContent = 'Failed to submit request';
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Request';
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit Request';
        }
    });

    if (refreshBtn) {
        refreshBtn.addEventListener('click', refreshList);
    }

    await refreshList();

    setInterval(async () => {
        const hasInProgress = list.querySelector(
            '.data-export-status.pending, .data-export-status.approved, .data-export-status.generating',
        );
        if (hasInProgress) {
            await refreshList();
        }
    }, 15000);
}

// Re-export helpers for potential external use
export { DATA_EXPORT_STATUS_LABELS, dataExportFormatBytes, dataExportFormatDate, dataExportSaveBlob };