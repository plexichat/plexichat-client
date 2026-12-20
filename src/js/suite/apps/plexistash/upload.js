/**
 * PlexiStash uploads — Drive-style file intake.
 *
 * Three entry points share one upload queue UI:
 * - {@link openFilePickerUpload}: native multi-file picker (the "Upload"
 *   button path — bypasses the generic creator dialog entirely).
 * - {@link uploadStashFiles}: programmatic upload of a File list.
 * - {@link ensureStashDropzone}: document-level drag-and-drop that activates
 *   whenever the Stash app home is visible.
 *
 * Uploads go through the XHR-based ``uploadStashFileWithProgress`` so each
 * queue row shows a real percent (progress bar + percent text). If XHR fails
 * before any bytes were sent (``error.before_upload``), the upload transparently
 * falls back to the plain fetch path (``uploadStashFile``). When the batch
 * finishes, the Stash home is refreshed through the launcher (dynamically
 * imported to avoid a static import cycle) and a
 * ``plexistash:items-updated`` event is dispatched.
 */

import { uploadStashFile, uploadStashFileWithProgress } from '../../../api/stash.js';
import { createUploadQueue, formatUploadSummary } from './upload-queue.js';
import { syncUploadQueueCount } from './upload-count-aria.js';
import { safeUploadFilename, safeUploadRelativePath } from './upload-path.js';

export { safeUploadFilename, safeUploadRelativePath } from './upload-path.js';

/** How long a succeeded queue row lingers before auto-dismiss (ms). */
const QUEUE_SUCCESS_LINGER_MS = 6000;

/**
 * Label shown once every byte has been sent (XHR progress reaches 100%) but
 * the server has not returned the created item yet. Large files can spend
 * noticeable time in this gap; freezing the last sub-100 percent next to a
 * full bar makes a healthy upload look stuck. Keep the ellipsis convention
 * used by the other in-flight label ('Uploading…').
 */
const UPLOAD_PROCESSING_LABEL = 'Processing…';

let queuePanel = null;
let queueList = null;
let queueCountEl = null;
let queueHideTimer = null;
let dropzoneInstalled = false;
let dragDepth = 0;
let dropOverlay = null;
let dropAnnouncer = null;

// Mirrors each visible row so pause/cancel/retry and partial-failure
// reporting are decided by one controller instead of ad-hoc flags.
const uploadQueue = createUploadQueue();

function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function readFileAsBytes(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

/**
 * Best-effort content type from the filename when the browser supplies none
 * (dragged files from some sources arrive with an empty ``type``).
 */
/**
 * Extension -> MIME table used by guessContentType().
 *
 * guessContentType() runs once per file in an upload batch (uploadStashFiles
 * loops over every picked/dropped file), and this table plus its extension
 * RegExp used to be rebuilt on every call. Build the read-only table once and
 * share it: lookups are the only use, so sharing cannot leak per-account
 * state. A build counter is exposed so one build across many files can be
 * asserted deterministically.
 */
const CONTENT_TYPE_EXT_RE = /\.([a-z0-9]+)$/;
let _contentTypeByExt = null;
export const contentTypeMapStats = { builds: 0 };
export function getContentTypeMap() {
    if (_contentTypeByExt === null) {
        _contentTypeByExt = Object.freeze({
            txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
            json: 'application/json', pdf: 'application/pdf',
            png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
            gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
            mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
            mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
            zip: 'application/zip',
        });
        contentTypeMapStats.builds += 1;
    }
    return _contentTypeByExt;
}
export function clearContentTypeMap() {
    _contentTypeByExt = null;
    contentTypeMapStats.builds = 0;
}

/**
 * Best-effort content type from the filename when the browser supplies none
 * (dragged files from some sources arrive with an empty ``type``).
 */
export function guessContentType(filename) {
    const ext = String(filename || '').toLowerCase().match(CONTENT_TYPE_EXT_RE);
    return ext ? (getContentTypeMap()[ext[1]] || '') : '';
}

/**
 * Shadow a file's untrusted name/path properties with sanitized values. The
 * underlying File object is preserved for byte reads; only the strings that
 * reach the upload payload are normalized. Mirrors the defineProperty approach
 * already used for `webkitRelativePath` in the folder-drop walker.
 * @param {File} file
 * @returns {File}
 */
function sanitizeUploadNames(file) {
    const name = safeUploadFilename(file.name);
    const rawRelative = typeof file.webkitRelativePath === 'string' ? file.webkitRelativePath : '';
    try {
        Object.defineProperty(file, 'name', { value: name, configurable: true });
        if (rawRelative) {
            Object.defineProperty(file, 'webkitRelativePath', {
                value: safeUploadRelativePath(rawRelative) || name,
                configurable: true,
            });
        }
    } catch {
        /* read-only host objects keep their browser-sanitized names */
    }
    return file;
}

/**
 * Derive the upload destination from the visible Stash home filters so drops
 * land in the collection the user is currently browsing. Falls back to a new
 * personal item with no collection.
 */
function activeUploadContext() {
    const home = typeof document !== 'undefined'
        ? document.querySelector('.plexisuite-stash-home')
        : null;
    let collectionId = null;
    const activeCollection = home?.querySelector('.plexistash-view-item.is-active[data-collection-id]')
    const rawId = activeCollection?.dataset.collectionId;
    // Snowflake ids exceed Number.MAX_SAFE_INTEGER: keep the raw string so
    // Number() cannot round it onto a different collection.
    if (rawId && /^\d+$/.test(String(rawId))) collectionId = String(rawId);
    return { scope: 'personal', collectionId };
}

// ---- Upload queue panel ---------------------------------------------------

function scheduleQueueDismiss() {
    if (queueHideTimer) clearTimeout(queueHideTimer);
    queueHideTimer = setTimeout(() => {
        queuePanel?.remove();
        queuePanel = null;
        queueList = null;
        queueCountEl = null;
    }, QUEUE_SUCCESS_LINGER_MS + 4000);
}

function updateQueueCount() {
    if (!queueCountEl || !queueList) return;
    const rows = queueList.querySelectorAll('.plexistash-upload-row');
    const done = queueList.querySelectorAll('.plexistash-upload-row.is-done').length;
    syncUploadQueueCount(queueCountEl, done, rows.length);
}

/**
 * Ensure the floating upload queue panel exists (bottom-right, above toasts).
 * @returns {HTMLElement} the rows container
 */
function ensureQueuePanel() {
    if (queueHideTimer) {
        clearTimeout(queueHideTimer);
        queueHideTimer = null;
    }
    if (queuePanel && document.contains(queuePanel)) return queueList;

    queuePanel = document.createElement('div');
    queuePanel.className = 'plexistash-upload-queue';
    queuePanel.setAttribute('role', 'status');
    queuePanel.setAttribute('aria-live', 'polite');
    queuePanel.setAttribute('aria-label', 'Upload progress');

    const head = document.createElement('div');
    head.className = 'plexistash-upload-queue-head';
    const title = document.createElement('strong');
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '2');
    title.textContent = 'Uploads';
    queueCountEl = document.createElement('span');
    queueCountEl.className = 'plexistash-upload-queue-count';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn plexistash-upload-queue-close';
    close.setAttribute('aria-label', 'Dismiss upload list');
    close.textContent = '×';
    close.addEventListener('click', () => {
        queuePanel?.remove();
        queuePanel = null;
        queueList = null;
        queueCountEl = null;
    });
    head.append(title, queueCountEl, close);

    queueList = document.createElement('ul');
    queueList.className = 'plexistash-upload-queue-list';

    queuePanel.append(head, queueList);
    document.body.appendChild(queuePanel);
    return queueList;
}

/**
 * Add a row for one file. Returned handles mutate its state in place.
 * @param {string} filename
 * @param {number} [size]
 */
export function addQueueRow(filename, size) {
    const list = ensureQueuePanel();
    const row = document.createElement('li');
    row.className = 'plexistash-upload-row is-working';
    row.dataset.filename = String(filename || '');
    const queueTask = uploadQueue.add({ name: String(filename || 'file'), size });
    row.setAttribute('aria-label', `Upload ${filename || 'file'}`);
    row.setAttribute('aria-busy', 'true');

    const icon = document.createElement('i');
    icon.className = 'ph ph-spinner';
    icon.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('span');
    copy.className = 'plexistash-upload-name';
    copy.textContent = String(filename || 'file');
    if (size != null) copy.title = `${filename} · ${formatBytes(size)}`;

    const state = document.createElement('span');
    state.className = 'plexistash-upload-state';
    // The row lives inside the queue panel's polite live region. Advance the
    // percent in an aria-live=off role=timer child so the parent status region
    // does not re-announce every tick; the stable label stays in the live
    // message child and is announced once.
    const stateMessage = document.createElement('span');
    stateMessage.className = 'plexistash-upload-state-message';
    const stateValue = document.createElement('span');
    stateValue.className = 'plexistash-upload-state-value';
    stateValue.setAttribute('role', 'timer');
    stateValue.setAttribute('aria-live', 'off');
    state.append(stateMessage, stateValue);
    function setUploadState(text, ticking = false) {
        // The message child sits in the queue panel's polite live region and
        // progress ticks repaint this row continuously. XHR percent is rounded
        // (and clamped), so many ticks carry the same copy -- notably every
        // event past 99.5% paints the terminal "Processing…" label. Assigning
        // identical text still replaces the region's text node and makes
        // assistive tech re-announce it, so only a real change may be written.
        const message = ticking ? '' : text;
        const value = ticking ? text : '';
        if (stateMessage.textContent !== message) stateMessage.textContent = message;
        if (stateValue.textContent !== value) stateValue.textContent = value;
    }
    setUploadState('Uploading…');

    // Recovery controls. Cancel is available while a transfer is in flight;
    // Retry reappears after a failure or a cancellation. Both are labelled
    // buttons so keyboard and screen-reader users can recover an upload too.
    const actions = document.createElement('span');
    actions.className = 'plexistash-upload-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'plexistash-upload-cancel';
    cancel.setAttribute('aria-label', `Cancel upload of ${filename || 'file'}`);
    cancel.title = 'Cancel upload';
    cancel.textContent = '×';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'plexistash-upload-retry';
    retry.setAttribute('aria-label', `Retry upload of ${filename || 'file'}`);
    retry.title = 'Retry upload';
    retry.textContent = 'Retry';
    retry.hidden = true;
    actions.append(cancel, retry);

    // Pause/resume is cooperative: the transfer checks the queue gate between
    // progress ticks. The button stays local to the row it controls.
    const pause = document.createElement('button');
    pause.type = 'button';
    pause.className = 'plexistash-upload-pause';
    pause.setAttribute('aria-label', `Pause upload of ${filename || 'file'}`);
    pause.title = 'Pause upload';
    pause.textContent = '⏸';
    actions.append(pause);
    let paused = false;
    // The pause control is a retained node across retries: a reset must refresh
    // its name/glyph/title together with `paused`, or a row paused before cancel
    // still announces "Resume upload" while the next click actually pauses.
    // One helper keeps the click path and the reset path in sync.
    function syncPauseControl() {
        pause.textContent = paused ? '▶' : '⏸';
        pause.title = paused ? 'Resume upload' : 'Pause upload';
        pause.setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'} upload of ${filename || 'file'}`);
    }
    pause.addEventListener('click', (event) => {
        event.stopPropagation();
        paused = !paused;
        if (paused) {
            uploadQueue.pause(queueTask.id);
            setUploadState('Paused');
        } else {
            uploadQueue.resume(queueTask.id);
            setUploadState('Uploading…');
        }
        syncPauseControl();
    });

    let cancelled = false;
    let onCancel = null;
    let onRetry = null;

    // Real upload progress: a thin bar pinned to the row's bottom edge plus a
    // percent readout in the state slot (width is always driven from JS).
    const barTrack = document.createElement('span');
    barTrack.className = 'plexistash-upload-bar-track';
    barTrack.setAttribute('role', 'progressbar');
    barTrack.setAttribute('aria-label', `Upload progress for ${filename || 'file'}`);
    barTrack.setAttribute('aria-valuemin', '0');
    barTrack.setAttribute('aria-valuemax', '100');
    barTrack.setAttribute('aria-valuenow', '0');
    Object.assign(barTrack.style, {
        position: 'absolute', left: '0', right: '0', bottom: '0',
        height: '3px', borderRadius: '999px', background: 'transparent',
        pointerEvents: 'none',
    });
    const bar = document.createElement('span');
    bar.className = 'plexistash-upload-bar';
    bar.setAttribute('aria-hidden', 'true');
    Object.assign(bar.style, {
        display: 'block', width: '0%', height: '100%', borderRadius: 'inherit',
        background: 'var(--accent-color, #4f8cff)', transition: 'width var(--dur-fast) linear', opacity: '0',
    });
    barTrack.appendChild(bar);

    row.append(icon, copy, state, actions);
    row.style.position = row.style.position || 'relative';
    row.appendChild(barTrack);
    list.appendChild(row);
    updateQueueCount();

    function setWorking() {
        cancelled = false;
        paused = false;
        uploadQueue.start(queueTask.id);
        pause.hidden = false;
        syncPauseControl();
        row.classList.remove('is-done', 'is-error', 'is-cancelled');
        row.classList.add('is-working');
        icon.className = 'ph ph-spinner';
        setUploadState('Uploading…');
        bar.style.background = 'var(--accent-color, #4f8cff)';
        bar.style.width = '0%';
        barTrack.setAttribute('aria-valuenow', '0');
        barTrack.style.display = '';
        row.setAttribute('aria-busy', 'true');
        cancel.hidden = false;
        retry.hidden = true;
        updateQueueCount();
    }

    cancel.addEventListener('click', (event) => {
        event.stopPropagation();
        if (cancelled) return;
        cancelled = true;
        uploadQueue.cancel(queueTask.id);
        pause.hidden = true;
        row.classList.remove('is-working', 'is-error', 'is-done');
        row.classList.add('is-cancelled');
        icon.className = 'ph ph-prohibit';
        setUploadState('Cancelled');
        cancel.hidden = true;
        row.setAttribute('aria-busy', 'false');
        retry.hidden = false;
        barTrack.style.display = 'none';
        updateQueueCount();
        onCancel?.();
    });
    retry.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!cancelled && !row.classList.contains('is-error')) return;
        setWorking();
        onRetry?.();
    });

    return {
        setProgress(percent) {
            // Bytes already on the wire cannot be recalled, but a paused row
            // must not be repainted by the ticks still arriving: the next
            // progress event used to overwrite the "Paused" label with a
            // percentage and advance the bar, making Pause look broken.
            if (cancelled || uploadQueue.waitWhilePaused(queueTask.id)) return;
            const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
            bar.style.opacity = '1';
            bar.style.width = `${value}%`;
            barTrack.setAttribute('aria-valuenow', String(value));
            if (value > 0 && value < 100) {
                icon.className = 'ph ph-upload-simple';
                setUploadState(`${value}%`, true);
            } else if (value === 100) {
                // Bytes are all on the wire, but the server is still decoding
                // and storing the item. Keep the spinner up and say so instead
                // of leaving a stale percent next to a full progress bar.
                icon.className = 'ph ph-spinner';
                setUploadState(UPLOAD_PROCESSING_LABEL);
            }
        },
        markDone(message = 'Done') {
            // A result that lands after the user cancelled must not repaint the
            // row as a success. Keep the existing "Cancelled" label/state (no
            // new UI string) and leave the cooperative queue state untouched.
            if (cancelled) return;
            uploadQueue.complete(queueTask.id);
            pause.hidden = true;
            row.classList.remove('is-working', 'is-error', 'is-cancelled');
            row.classList.add('is-done');
            icon.className = 'ph ph-check-circle';
            setUploadState(message);
            bar.style.width = '100%';
            barTrack.setAttribute('aria-valuenow', '100');
            barTrack.style.display = 'none';
            row.setAttribute('aria-busy', 'false');
            cancel.hidden = true;
            retry.hidden = true;
            updateQueueCount();
            scheduleQueueDismiss();
        },
        markFailed(message = 'Failed') {
            // Same late-result guard as markDone: a cancelled row keeps its
            // "Cancelled" preview instead of flipping to Failed + Retry.
            if (cancelled) return;
            uploadQueue.fail(queueTask.id, message);
            pause.hidden = true;
            row.classList.remove('is-working', 'is-done', 'is-cancelled');
            row.classList.add('is-error');
            icon.className = 'ph ph-warning-circle';
            setUploadState(message);
            // --danger-color is a token no theme declares, so the old
            // hardcoded #e5484d fallback always painted the failed bar --
            // below the 3:1 non-text minimum on the queue panel in nord
            // (~2.56:1 on --bg-elevated). --danger-hover, the stronger
            // danger tone every theme declares, clears AA there.
            bar.style.background = 'var(--danger-hover)';
            row.setAttribute('aria-busy', 'false');
            cancel.hidden = true;
            retry.hidden = false;
            updateQueueCount();
            // Keep failures visible until dismissed; cancel any pending auto-hide.
            if (queueHideTimer) {
                clearTimeout(queueHideTimer);
                queueHideTimer = null;
            }
        },
        isCancelled: () => cancelled,
        shouldProceed: () => uploadQueue.shouldProceed(queueTask.id),
        reset: setWorking,
        setHandlers(handlers = {}) {
            onCancel = handlers.onCancel || null;
            onRetry = handlers.onRetry || null;
        },
    };
}

/**
 * Re-render the Stash home so fresh items appear without a manual reload.
 * The refresh hook is imported dynamically on purpose: importing it
 * statically from here would create a launcher → stash-home → upload →
 * launcher cycle. It resolves to the tiny launcher/refresh.js shim rather than
 * launcher.js itself, so a dynamic import does not drag the whole launcher
 * graph into a second chunk (and produce a duplicate static/dynamic import of
 * launcher.js).
 */
async function refreshStashHome() {
    try {
        const { openSuiteHome } = await import('../../launcher/refresh.js');
        await openSuiteHome('plexistash', null, false);
    } catch {
        /* best effort only */
    }
}

// ---- Core upload flow ------------------------------------------------------

/**
 * Upload a batch of files to Stash, tracking each one in the shared queue UI.
 *
 * @param {File[]|FileList|Array<File>} files
 * @param {{scope?: string, collectionId?: number|string|null}} [options]
 * @returns {Promise<{uploaded: number, failed: number, cancelled: number, items: Object[]}>}
 */
export async function uploadStashFiles(files, options = {}) {
    const list = Array.from(files || []).filter((file) => file && typeof file.name === 'string');
    if (!list.length) return { uploaded: 0, failed: 0, items: [] };

    const context = activeUploadContext();
    const scope = options.scope || context.scope || 'personal';
    const collectionId = options.collectionId !== undefined
        ? options.collectionId
        : context.collectionId;

    let uploaded = 0;
    let failed = 0;
    let cancelled = 0;
    const items = [];

    for (const rawFile of list) {
        const file = sanitizeUploadNames(rawFile);
        const row = addQueueRow(file.name, file.size);
        let settled = false;

        const fail = (message) => {
            if (!settled) { failed += 1; settled = true; }
            row.markFailed(message);
            window.showToast(`Could not upload ${file.name}: ${message}`, 'error');
        };

        const runUpload = async () => {
            if (row.isCancelled()) return;
            row.reset();
            try {
                // Fire-and-forget the byte read so the spinner paints first.
                await Promise.resolve();
                const bytes = await readFileAsBytes(file);
                if (row.isCancelled()) return;
                const payload = {
                    title: file.webkitRelativePath || file.name,
                    filename: file.name,
                    content: bytesToBase64(bytes),
                    content_type: file.type || guessContentType(file.name) || 'application/octet-stream',
                    scope,
                    collection_id: collectionId != null && collectionId !== ''
                        ? String(collectionId)
                        : null,
                };
                // Real progress via XHR; fall back to the plain fetch path only
                // when XHR failed before any bytes were sent.
                let result = await uploadStashFileWithProgress(
                    payload,
                    (progress) => { if (!row.isCancelled()) row.setProgress(progress.percent); },
                );
                if (row.isCancelled()) return;
                if (result?.error?.before_upload) {
                    delete result.error.before_upload;
                    row.setProgress(0);
                    result = await uploadStashFile(payload);
                }
                if (row.isCancelled()) return;
                if (result?.error) {
                    fail(result.error.message || 'Upload failed');
                    return;
                }
                const item = result?.item || result?.data || result;
                if (!settled) {
                    if (item && typeof item === 'object') items.push(item);
                    uploaded += 1;
                    settled = true;
                }
                row.markDone(formatBytes(file.size));
            } catch (error) {
                if (row.isCancelled()) return;
                fail(error.message || 'Upload failed');
            }
        };

        row.setHandlers({
            onCancel: () => {
                cancelled += 1;
                window.dispatchEvent(new CustomEvent('plexistash:upload-cancelled', {
                    detail: { filename: file.name },
                }));
            },
            onRetry: () => void runUpload(),
        });
        await runUpload();
    }


    if (uploaded > 0) {
        window.showToast(
            uploaded === 1 ? '1 file uploaded' : `${uploaded} files uploaded`,
            'success',
        );
        await refreshStashHome();
    }
    const summary = uploadQueue.summary();
    if (summary.hasPartialFailure) {
        window.showToast(formatUploadSummary(summary), 'warning');
    }
    window.dispatchEvent(new CustomEvent('plexistash:items-updated', {
        detail: { uploaded, failed, cancelled, items, summary },
    }));
    return { uploaded, failed, items, summary };
}

/**
 * Open the native multi-file picker and immediately upload whatever the user
 * selects. This is the function the Stash "Upload" action-row button should
 * call — it deliberately bypasses the generic creator dialog.
 *
 * @param {{scope?: string, collectionId?: number|string|null}} [options]
 */
export function openFilePickerUpload(options = {}) {
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.style.display = 'none';
    input.setAttribute('aria-hidden', 'true');
    input.addEventListener('change', () => {
        const files = Array.from(input.files || []);
        void uploadStashFiles(files, options).finally(() => input.remove());
    });
    document.body.appendChild(input);
    input.click();
}

// ---- Drag-and-drop ---------------------------------------------------------

function stashHomeVisible() {
    return Boolean(document.querySelector('.plexisuite-stash-home'));
}

/**
 * Screen-reader counterpart to the visual drop overlay. The overlay is
 * pointer-events:none decoration and aria-hidden to avoid duplicate output;
 * a persistent live region announces the drop state instead of colour/blur.
 */
function ensureDropAnnouncer() {
    if (dropAnnouncer?.isConnected) return dropAnnouncer;
    dropAnnouncer = document.createElement('div');
    dropAnnouncer.className = 'plexistash-dropzone-live';
    dropAnnouncer.setAttribute('role', 'status');
    dropAnnouncer.setAttribute('aria-live', 'polite');
    dropAnnouncer.setAttribute('aria-atomic', 'true');
    dropAnnouncer.textContent = '';
    document.body.appendChild(dropAnnouncer);
    return dropAnnouncer;
}

/**
 * Write a message into the persistent drop live region only when it changes.
 *
 * A file drag fires `dragenter` on every nested element it crosses, so
 * showDropOverlay() runs repeatedly with the same copy. Rewriting identical
 * text into a polite live region replaces the text node on each pass and makes
 * assistive tech re-announce the same stale status (WCAG 4.1.3). Guard the
 * write so the announcement fires once per actual state change. Pure and
 * DOM-shallow: a stub with a `textContent` property is enough to test it.
 *
 * @returns {boolean} true when the region text actually changed
 */
export function setDropAnnouncement(region, text) {
    if (!region) return false;
    const message = typeof text === 'string' ? text : '';
    if (region.textContent === message) return false;
    region.textContent = message;
    return true;
}

function showDropOverlay() {
    if (!stashHomeVisible()) return;
    setDropAnnouncement(ensureDropAnnouncer(), 'Drop files or folders to upload to Stash');
    const home = document.querySelector('.plexisuite-stash-home');
    if (!home) return;
    if (dropOverlay && dropOverlay.isConnected) return;
    dropOverlay = document.createElement('div');
    dropOverlay.className = 'plexistash-dropzone';
    dropOverlay.setAttribute('aria-hidden', 'true');

    const inner = document.createElement('div');
    inner.className = 'plexistash-dropzone-inner';
    const icon = document.createElement('i');
    icon.className = 'ph ph-upload-simple';
    const text = document.createElement('strong');
    text.textContent = 'Drop files or folders to upload to Stash';
    inner.append(icon, text);
    dropOverlay.appendChild(inner);
    home.appendChild(dropOverlay);
}

function hideDropOverlay() {
    dropOverlay?.remove();
    dropOverlay = null;
    dragDepth = 0;
    setDropAnnouncement(dropAnnouncer, '');
}

// ---- Dropped folder traversal --------------------------------------------

const MAX_DROP_DEPTH = 20;
const MAX_DROP_FILES = 2000;

function readEntryFile(entry) {
    return new Promise((resolve) => {
        try {
            entry.file((file) => resolve(file || null), () => resolve(null));
        } catch {
            resolve(null);
        }
    });
}

function readDirectoryBatch(reader) {
    return new Promise((resolve) => {
        try {
            reader.readEntries((entries) => resolve(Array.isArray(entries) ? entries : []), () => resolve([]));
        } catch {
            resolve([]);
        }
    });
}

async function walkDropEntry(entry, prefix, out, depth = 0) {
    if (!entry || depth > MAX_DROP_DEPTH || out.length >= MAX_DROP_FILES) return;
    const name = String(entry.name || '');
    if (!name || name === '.' || name === '..') return;
    const relativePath = prefix ? `${prefix}/${name}` : name;

    if (entry.isFile) {
        const file = await readEntryFile(entry);
        if (!file) return;
        if (prefix) {
            // Keep the folder-relative path visible in the upload title while
            // preserving the real filename for the media layer.
            try {
                Object.defineProperty(file, 'webkitRelativePath', {
                    value: relativePath, configurable: true, writable: false,
                });
            } catch {
                // Some engines expose a read-only property; the file still uploads.
            }
        }
        out.push(file);
        return;
    }
    if (!entry.isDirectory || !entry.createReader) return;
    const reader = entry.createReader();
    // A reader returns entries in batches; an empty batch ends the walk.
    for (let batchIndex = 0; batchIndex < 1000 && out.length < MAX_DROP_FILES; batchIndex += 1) {
        const batch = await readDirectoryBatch(reader);
        if (!batch.length) break;
        await Promise.all(batch.map((child) => walkDropEntry(child, relativePath, out, depth + 1)));
    }
}

/**
 * Resolve every file from a drop, walking dropped directories recursively.
 * Browsers without the webkit entry API fall back to ``dataTransfer.files``.
 * @param {DataTransfer} dataTransfer
 * @returns {Promise<File[]>}
 */
export async function collectDroppedFiles(dataTransfer) {
    const items = dataTransfer?.items ? Array.from(dataTransfer.items) : [];
    const entries = items
        .filter((item) => item && item.kind === 'file' && typeof item.webkitGetAsEntry === 'function')
        .map((item) => item.webkitGetAsEntry())
        .filter(Boolean);
    if (!entries.length) return Array.from(dataTransfer?.files || []);

    const files = [];
    await Promise.all(entries.map((entry) => walkDropEntry(entry, '', files)));
    return files;
}

/**
 * A drag only counts as a file drop when the transfer advertises files. Text
 * drags (launcher tiles, selection, tab reorder) must keep their native
 * behaviour, but a file drag must never be allowed to fall through to the
 * browser: dropping a file on a page with no drop target navigates away from
 * the app and loses the composer draft and all in-memory state.
 */
function isFileDrag(event) {
    const transfer = event.dataTransfer;
    if (!transfer) return false;
    if (transfer.types && Array.from(transfer.types).includes('Files')) return true;
    if (transfer.files && transfer.files.length) return true;
    return Boolean(transfer.items && Array.from(transfer.items).some(
        (item) => item && item.kind === 'file',
    ));
}

/**
 * Install document-level drag-and-drop handlers that activate whenever the
 * Stash app home is on screen. Idempotent — safe to call repeatedly.
 */
export function ensureStashDropzone() {
    if (dropzoneInstalled || typeof document === 'undefined') return;
    // Minimal DOM shims (unit tests, SSR) expose a document stub without the
    // element factories/body this module needs. Defer activation until a real
    // DOM is present instead of throwing while the module is evaluated.
    if (typeof document.createElement !== 'function'
        || typeof document.addEventListener !== 'function'
        || !document.body) return;
    dropzoneInstalled = true;
    ensureDropAnnouncer();

    document.addEventListener('dragenter', (event) => {
        if (!isFileDrag(event) || !stashHomeVisible()) return;
        event.preventDefault();
        dragDepth += 1;
        showDropOverlay();
    });
    document.addEventListener('dragover', (event) => {
        if (!isFileDrag(event)) return;
        // Suppress navigation even when Stash is not on screen: this is the
        // only handler standing between a stray file drop and a full reload.
        event.preventDefault();
        if (!stashHomeVisible()) return;
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', () => {
        if (!stashHomeVisible()) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) hideDropOverlay();
    });
    document.addEventListener('drop', (event) => {
        if (!isFileDrag(event)) return;
        // Keep the user in the app regardless of where the file was dropped.
        event.preventDefault();
        if (!stashHomeVisible()) {
            window.showToast?.('Open Stash to upload dropped files', 'info');
            return;
        }
        hideDropOverlay();
        const transfer = event.dataTransfer;
        void collectDroppedFiles(transfer)
            .then((files) => {
                if (files && files.length) {
                    void uploadStashFiles(files);
                } else {
                    // An empty folder drop (or entries the browser refused
                    // to read) resolves to zero files. Without a reason
                    // here the drop vanished silently: the overlay cleared
                    // and nothing was queued or explained.
                    window.showToast?.('No readable files in that drop', 'error');
                }
            })
            .catch(() => window.showToast?.('Could not read dropped files', 'error'));
    });
}

// Activate the dropzone as soon as this module loads in a browser context.
if (typeof document !== 'undefined') {
    ensureStashDropzone();
}
