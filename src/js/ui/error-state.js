/**
 * Error state with a retry action and preserved error context.
 *
 * Renders a `role="alert"` region, keeps the original error object on the
 * returned element (`getError()`), passes it to the retry callback and can
 * expose a collapsible details panel with the message and stack trace.
 */

/**
 * Payload for the collapsible "Error details" disclosure. Shared by the
 * initial render and by update() so a reused error state can never expose
 * the previous error's stack trace inside the disclosure.
 */
function errorDetailsText(error) {
    return (error && (error.stack || error.message)) || String(error ?? 'No details available');
}

/**
 * @param {object} [options]
 * @param {*} [options.error=null] - Original error; kept and passed to onRetry.
 * @param {string} [options.title='Something went wrong'] - Heading text.
 * @param {string} [options.message=''] - Explanation; falls back to error.message.
 * @param {string} [options.retryLabel='Retry'] - Retry button text; empty disables it.
 * @param {Function|null} [options.onRetry=null] - Called with (error, clickEvent).
 * @param {boolean} [options.showDetails=false] - Render a collapsible details panel.
 * @param {string} [options.className=''] - Extra root class.
 * @returns {HTMLElement & {getError: Function, update: Function, destroy: Function}}
 */
export function createErrorState(options = {}) {
    const {
        error = null,
        title = 'Something went wrong',
        message = '',
        retryLabel = 'Retry',
        onRetry = null,
        showDetails = false,
        className = '',
    } = options;

    const root = document.createElement('div');
    root.className = `pcx-error-state ${className}`.trim();
    root.setAttribute('role', 'alert');

    const iconEl = document.createElement('div');
    iconEl.className = 'pcx-error-state-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.textContent = '⚠️';

    const titleEl = document.createElement('h3');
    titleEl.className = 'pcx-error-state-title';
    titleEl.textContent = title;

    const messageEl = document.createElement('p');
    messageEl.className = 'pcx-error-state-message';
    messageEl.textContent = message || (error && error.message) || 'An unexpected error occurred.';

    root.append(iconEl, titleEl, messageEl);

    let detailsPre = null;
    if (showDetails) {
        const details = document.createElement('details');
        details.className = 'pcx-error-state-details';
        const summary = document.createElement('summary');
        summary.textContent = 'Error details';
        const pre = document.createElement('pre');
        pre.textContent = errorDetailsText(error);
        pre.setAttribute('tabindex', '0');
        pre.setAttribute('role', 'region');
        pre.setAttribute('aria-label', 'Error details');
        details.append(summary, pre);
        root.appendChild(details);
        detailsPre = pre;
    }

    let currentError = error;

    let retry = null;
    let handleRetry = null;
    if (retryLabel) {
        retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary pcx-error-state-retry';
        retry.textContent = retryLabel;
        if (typeof onRetry === 'function') {
            handleRetry = (event) => onRetry(currentError, event);
            retry.addEventListener('click', handleRetry);
        }
        root.appendChild(retry);
    }

    root.getError = () => currentError;
    root.retry = retry;
    root.update = (nextError, nextMessage) => {
        currentError = nextError;
        if (nextMessage) messageEl.textContent = nextMessage;
        else if (nextError && nextError.message) messageEl.textContent = nextError.message;
        // Keep the disclosure in sync with the alert: without this a reused
        // state leaves the previous error's stack in an openable <details>.
        if (detailsPre) detailsPre.textContent = errorDetailsText(nextError);
    };
    root.destroy = () => {
        if (retry && handleRetry) retry.removeEventListener('click', handleRetry);
        if (root.parentNode) root.parentNode.removeChild(root);
    };
    return root;
}
