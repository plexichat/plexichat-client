// Progress-aware bulk operations with partial-failure reporting and retry.
//
// `runBulkItems` runs one operation per item, records every success/failure, and
// reports progress after each item. Failures keep a reference to the original
// item so `retryFailed` can re-run only what did not succeed. The renderer uses
// a real progressbar and an aria-live region so assistive tech hears updates.

/**
 * Run an operation for every item, collecting per-item outcomes.
 *
 * @param {Array} items
 * @param {Function} runOne receives (item, index); a truthy/error result means failure
 * @param {{onProgress?: Function, labelOf?: Function}} [options]
 * @returns {Promise<{total: number, succeeded: Array, failed: Array, done: boolean}>}
 */
export async function runBulkItems(items = [], runOne, { onProgress, labelOf } = {}) {
    const list = Array.isArray(items) ? items : [];
    const succeeded = [];
    const failed = [];
    const label = typeof labelOf === 'function' ? labelOf : (item) => item?.title || item?.name || String(item?.id ?? 'item');
    const report = (index) => {
        if (typeof onProgress === 'function') {
            onProgress({
                total: list.length,
                completed: succeeded.length + failed.length,
                succeeded: succeeded.length,
                failed: failed.length,
                index,
            });
        }
    };

    for (let index = 0; index < list.length; index += 1) {
        const item = list[index];
        try {
            const result = await runOne(item, index);
            const isFailure = result === false || result?.error || result instanceof Error;
            if (isFailure) {
                failed.push({ item, index, label: label(item), error: normalizeError(result) });
            } else {
                succeeded.push({ item, index, result });
            }
        } catch (error) {
            failed.push({ item, index, label: label(item), error: normalizeError(error) });
        }
        report(index);
    }
    return {
        total: list.length,
        succeeded,
        failed,
        done: succeeded.length + failed.length === list.length,
    };
}

function normalizeError(result) {
    if (result instanceof Error) return result.message || 'Error';
    if (result?.error?.message) return String(result.error.message);
    if (typeof result?.error === 'string') return result.error;
    return 'Operation failed';
}

/**
 * Re-run only the failed items, merging new successes into the prior result.
 * Items that fail again remain in the returned `failed` list for another retry.
 */
export async function retryFailed(previous = {}, runOne, options = {}) {
    const failedItems = Array.isArray(previous.failed) ? previous.failed.map((entry) => entry.item) : [];
    if (!failedItems.length) return previous;
    const retry = await runBulkItems(failedItems, runOne, options);
    return {
        total: Number(previous.total) || 0,
        succeeded: [...(Array.isArray(previous.succeeded) ? previous.succeeded : []), ...retry.succeeded],
        failed: retry.failed,
        done: true,
        retried: retry.total,
    };
}

/** A compact, testable summary of an operation result. */
export function summarize(result = {}) {
    const total = Number(result.total) || 0;
    const failed = Array.isArray(result.failed) ? result.failed.length : 0;
    const succeeded = Array.isArray(result.succeeded) ? result.succeeded.length : 0;
    return {
        total,
        succeeded,
        failed,
        complete: succeeded + failed >= total,
        allSucceeded: failed === 0 && succeeded + failed >= total,
    };
}

/** Render a progress panel with a progressbar, a live status and retry CTAs. */
export function renderBulkProgress(progress = {}, { onRetry, live } = {}) {
    const root = document.createElement('div');
    root.className = 'plexisuite-bulk-progress';
    const total = Number(progress.total) || 0;
    const completed = Number(progress.completed) || 0;
    const failed = Number(progress.failed) || 0;

    const bar = document.createElement('div');
    bar.className = 'plexisuite-bulk-progress-track';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Bulk operation progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total || 1));
    bar.setAttribute('aria-valuenow', String(completed));
    bar.setAttribute('aria-valuetext', `${completed} of ${total} processed`);
    const fill = document.createElement('div');
    fill.className = 'plexisuite-bulk-progress-fill';
    fill.style.width = `${total ? Math.round((completed / total) * 100) : 0}%`;
    bar.appendChild(fill);
    root.appendChild(bar);

    const status = document.createElement('p');
    status.className = 'plexisuite-bulk-progress-status';
    status.textContent = `${completed} of ${total} processed${failed ? ` · ${failed} failed` : ''}`;
    root.appendChild(status);

    const announcer = document.createElement('div');
    announcer.className = 'plexisuite-bulk-progress-live';
    announcer.setAttribute('aria-live', live || 'polite');
    announcer.setAttribute('role', 'status');
    announcer.textContent = status.textContent;
    root.appendChild(announcer);

    if (failed > 0 && typeof onRetry === 'function') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary btn-sm plexisuite-bulk-retry';
        retry.textContent = `Retry ${failed} failed`;
        retry.addEventListener('click', () => onRetry());
        root.appendChild(retry);
    }
    return root;
}

/** Render the detailed list of failed items with per-item retry buttons. */
export function renderFailedItems(result = {}, { onRetryItem } = {}) {
    const root = document.createElement('ul');
    root.className = 'plexisuite-bulk-failures';
    for (const entry of (Array.isArray(result.failed) ? result.failed : [])) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${entry.label || 'Item'}: ${entry.error || 'failed'}`;
        li.appendChild(label);
        if (typeof onRetryItem === 'function') {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn btn-secondary btn-sm';
            retry.textContent = 'Retry';
            retry.setAttribute('aria-label', `Retry ${entry.label || 'item'}`);
            retry.addEventListener('click', () => onRetryItem(entry.item));
            li.appendChild(retry);
        }
        root.appendChild(li);
    }
    return root;
}
