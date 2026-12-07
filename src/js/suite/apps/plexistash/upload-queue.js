/**
 * PlexiStash upload queue state machine and row renderer.
 *
 * The queue is intentionally a pure controller: it decides which tasks are
 * running, paused, canceled, failed or done, and exposes cooperative gates that
 * the XHR upload flow checks between progress ticks. It never performs network
 * I/O itself, so pause/cancel/retry and partial-failure reporting can be unit
 * tested without a server.
 *
 * Cancellation is cooperative: the API layer checks {@link shouldProceed}
 * before starting each file and while reporting progress. Bytes already sent
 * for an in-flight request cannot be recalled, but no further work starts and
 * the row is reported as canceled rather than silently dropped.
 */

export const UPLOAD_STATUS = Object.freeze({
    queued: 'queued',
    uploading: 'uploading',
    paused: 'paused',
    done: 'done',
    failed: 'failed',
    canceled: 'canceled',
});

const ACTIVE = new Set([UPLOAD_STATUS.queued, UPLOAD_STATUS.uploading, UPLOAD_STATUS.paused]);

function clampPercent(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
}

/**
 * Create an in-memory upload queue.
 * @param {{now?: Function}} [options]
 */
export function createUploadQueue({ now = Date.now } = {}) {
    const tasks = new Map();
    let seq = 0;

    function get(id) {
        return tasks.get(String(id)) || null;
    }
    function touch(task) {
        task.updatedAt = now();
        return task;
    }
    function requireTask(id) {
        const task = get(id);
        if (!task) throw new Error(`Unknown upload task: ${id}`);
        return task;
    }

    const queue = {
        add({ id, name, size = 0 } = {}) {
            const key = id != null ? String(id) : `upload-${++seq}`;
            const task = touch({
                id: key,
                name: String(name || 'file'),
                size: Math.max(0, Number(size) || 0),
                status: UPLOAD_STATUS.queued,
                progress: 0,
                attempts: 0,
                error: null,
                item: null,
                createdAt: now(),
                updatedAt: 0,
            });
            tasks.set(key, task);
            return { ...task };
        },
        get(id) {
            const task = get(id);
            return task ? { ...task } : null;
        },
        list() {
            return Array.from(tasks.values()).map((task) => ({ ...task }));
        },
        start(id) {
            const task = requireTask(id);
            if (task.status === UPLOAD_STATUS.canceled || task.status === UPLOAD_STATUS.done) return { ...task };
            task.status = UPLOAD_STATUS.uploading;
            task.attempts += 1;
            task.error = null;
            return { ...touch(task) };
        },
        setProgress(id, percent) {
            const task = requireTask(id);
            if (task.status !== UPLOAD_STATUS.uploading) return { ...task };
            task.progress = clampPercent(percent);
            return { ...touch(task) };
        },
        pause(id) {
            const task = requireTask(id);
            if (task.status === UPLOAD_STATUS.uploading || task.status === UPLOAD_STATUS.queued) {
                task.status = UPLOAD_STATUS.paused;
                touch(task);
            }
            return { ...task };
        },
        resume(id) {
            const task = requireTask(id);
            if (task.status === UPLOAD_STATUS.paused) {
                task.status = UPLOAD_STATUS.queued;
                touch(task);
            }
            return { ...task };
        },
        cancel(id) {
            const task = requireTask(id);
            if (ACTIVE.has(task.status)) {
                task.status = UPLOAD_STATUS.canceled;
                task.error = 'Canceled';
                touch(task);
            }
            return { ...task };
        },
        retry(id) {
            const task = requireTask(id);
            if (task.status === UPLOAD_STATUS.failed || task.status === UPLOAD_STATUS.canceled) {
                task.status = UPLOAD_STATUS.queued;
                task.progress = 0;
                task.error = null;
                touch(task);
            }
            return { ...task };
        },
        complete(id, item = null) {
            const task = requireTask(id);
            task.status = UPLOAD_STATUS.done;
            task.progress = 100;
            task.item = item;
            task.error = null;
            return { ...touch(task) };
        },
        fail(id, message = 'Upload failed') {
            const task = requireTask(id);
            if (task.status === UPLOAD_STATUS.canceled) return { ...task };
            task.status = UPLOAD_STATUS.failed;
            task.error = String(message);
            return { ...touch(task) };
        },
        /** Cooperative gate: false when the task should stop before more work. */
        shouldProceed(id) {
            const task = get(id);
            return Boolean(task && ACTIVE.has(task.status) && task.status !== UPLOAD_STATUS.paused);
        },
        waitWhilePaused(id) {
            const task = get(id);
            return Boolean(task && task.status === UPLOAD_STATUS.paused);
        },
        summary() {
            const all = Array.from(tasks.values());
            const count = (status) => all.filter((task) => task.status === status).length;
            const done = count(UPLOAD_STATUS.done);
            const failed = count(UPLOAD_STATUS.failed);
            const canceled = count(UPLOAD_STATUS.canceled);
            return {
                total: all.length,
                done,
                failed,
                canceled,
                pending: count(UPLOAD_STATUS.queued) + count(UPLOAD_STATUS.uploading) + count(UPLOAD_STATUS.paused),
                // A partial failure is a batch with both successes and failures.
                hasPartialFailure: done > 0 && failed > 0,
                allFailed: all.length > 0 && failed === all.length,
            };
        },
        clear() {
            tasks.clear();
        },
        snapshot() {
            return { tasks: this.list(), summary: this.summary() };
        },
    };
    return queue;
}

/** Human-readable state label for a task. */
export function uploadStatusLabel(task) {
    switch (task?.status) {
        case UPLOAD_STATUS.queued: return 'Queued';
        case UPLOAD_STATUS.uploading: return task.progress > 0 ? `${task.progress}%` : 'Uploading…';
        case UPLOAD_STATUS.paused: return 'Paused';
        case UPLOAD_STATUS.done: return 'Done';
        case UPLOAD_STATUS.failed: return task.error || 'Failed';
        case UPLOAD_STATUS.canceled: return 'Canceled';
        default: return '';
    }
}

function actionButton(label, iconName, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'plexistash-upload-action';
    btn.setAttribute('aria-label', label);
    btn.title = label;
    const glyph = document.createElement('i');
    const safe = String(iconName || 'square').replace(/^ph-/, '');
    glyph.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'square'}`;
    glyph.setAttribute('aria-hidden', 'true');
    btn.appendChild(glyph);
    btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick?.();
    });
    return btn;
}

/**
 * Build a single queue row bound to a task snapshot. Buttons call the injected
 * handlers; visibility is derived from the task status so paused tasks show
 * Resume, failed/canceled tasks show Retry, and active tasks show Pause/Cancel.
 *
 * @param {object} task
 * @param {{onPause?: Function, onResume?: Function, onCancel?: Function, onRetry?: Function}} handlers
 * @returns {{element: HTMLElement, update: (task: object) => void}}
 */
export function createUploadTaskRow(task, handlers = {}) {
    const row = document.createElement('li');
    row.className = 'plexistash-upload-row';
    row.dataset.uploadId = String(task.id);

    const icon = document.createElement('i');
    icon.className = 'ph ph-spinner';
    icon.setAttribute('aria-hidden', 'true');

    const name = document.createElement('span');
    name.className = 'plexistash-upload-name';
    name.textContent = task.name;

    const state = document.createElement('span');
    state.className = 'plexistash-upload-state';
    state.setAttribute('role', 'status');
    state.setAttribute('aria-live', 'polite');
    // The percentage advances on every progress event. Keep it in a child
    // with role=timer / aria-live=off so the parent status region announces
    // the stable label once instead of re-reading "1%", "2%", ... per tick.
    const stateMessage = document.createElement('span');
    stateMessage.className = 'plexistash-upload-state-message';
    const stateValue = document.createElement('span');
    stateValue.className = 'plexistash-upload-state-value';
    stateValue.setAttribute('role', 'timer');
    stateValue.setAttribute('aria-live', 'off');
    state.append(stateMessage, stateValue);

    const track = document.createElement('span');
    track.className = 'plexistash-upload-bar-track';
    // The fill is visual only, but the bar represents real upload progress.
    // Expose it as a named progressbar so assistive tech can report the value
    // instead of encountering a hidden, silent bar.
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', `Upload progress for ${task.name || 'file'}`);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(clampPercent(task.progress)));
    const bar = document.createElement('span');
    bar.className = 'plexistash-upload-bar';
    bar.setAttribute('aria-hidden', 'true');
    track.appendChild(bar);

    const actions = document.createElement('span');
    actions.className = 'plexistash-upload-actions';
    const pause = actionButton('Pause upload', 'pause', () => handlers.onPause?.(task.id));
    const resume = actionButton('Resume upload', 'play', () => handlers.onResume?.(task.id));
    const cancel = actionButton('Cancel upload', 'x', () => handlers.onCancel?.(task.id));
    const retry = actionButton('Retry upload', 'arrow-clockwise', () => handlers.onRetry?.(task.id));
    actions.append(pause, resume, cancel, retry);

    row.append(icon, name, state, actions, track);

    function update(next) {
        const t = next || task;
        row.dataset.status = t.status;
        row.classList.toggle('is-working', t.status === UPLOAD_STATUS.uploading);
        row.classList.toggle('is-paused', t.status === UPLOAD_STATUS.paused);
        row.classList.toggle('is-done', t.status === UPLOAD_STATUS.done);
        row.classList.toggle('is-error', t.status === UPLOAD_STATUS.failed);
        row.classList.toggle('is-canceled', t.status === UPLOAD_STATUS.canceled);

        icon.className = 'ph ph-'
            + (t.status === UPLOAD_STATUS.done ? 'check-circle'
                : (t.status === UPLOAD_STATUS.failed || t.status === UPLOAD_STATUS.canceled) ? 'warning-circle'
                    : (t.status === UPLOAD_STATUS.paused ? 'pause-circle' : 'upload-simple'));
        // A failed task renders its error text here. Errors interrupt
        // (role=alert / assertive); routine states (queued/uploading/paused/
        // done/canceled) stay polite/status. The caller-supplied error copy is
        // written verbatim below - only the live-region urgency changes.
        const failed = t.status === UPLOAD_STATUS.failed;
        state.setAttribute('role', failed ? 'alert' : 'status');
        state.setAttribute('aria-live', failed ? 'assertive' : 'polite');
        const label = uploadStatusLabel(t);
        // Only the in-flight percentage changes rapidly. Route it into the
        // aria-live=off timer child; the parent's live text stays the stable
        // "Uploading…" label, announced once instead of on every percent.
        const isTicking = t.status === UPLOAD_STATUS.uploading && t.progress > 0;
        stateMessage.textContent = isTicking ? '' : label;
        stateValue.textContent = isTicking ? label : '';
        const percent = clampPercent(t.progress);
        bar.style.width = `${percent}%`;
        track.setAttribute('aria-valuenow', String(percent));

        pause.hidden = t.status !== UPLOAD_STATUS.uploading && t.status !== UPLOAD_STATUS.queued;
        resume.hidden = t.status !== UPLOAD_STATUS.paused;
        cancel.hidden = !ACTIVE.has(t.status);
        retry.hidden = t.status !== UPLOAD_STATUS.failed && t.status !== UPLOAD_STATUS.canceled;
    }
    update(task);
    return { element: row, update };
}

/** Build an accessible summary line for a finished batch. */
export function formatUploadSummary(summary) {
    if (!summary?.total) return '';
    const parts = [`${summary.done} uploaded`];
    if (summary.failed) parts.push(`${summary.failed} failed`);
    if (summary.canceled) parts.push(`${summary.canceled} canceled`);
    if (summary.hasPartialFailure) return `${parts.join(', ')} — review the failed rows above.`;
    return parts.join(', ');
}
