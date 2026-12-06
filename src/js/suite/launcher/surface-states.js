// Consistent empty, loading and error states for every launcher surface.
//
// Each state renderer returns a self-contained element with an icon, copy, an
// optional CTA button and the correct ARIA role. `createAnnouncer` provides a
// single aria-live region per surface so status changes are spoken once, and
// `renderSurfaceState` is a small dispatcher keyed by state name.

function surfaceIcon(name, className) {
    const value = String(name || 'squares-four').replace(/^ph-/, '');
    const safe = /^[a-z0-9-]+$/.test(value) ? value : 'squares-four';
    const icon = document.createElement('i');
    icon.className = `ph ph-${safe}${className ? ` ${className}` : ''}`;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

const DEFAULT_COPY = {
    empty: { title: 'Nothing here yet', detail: 'Try another search or create something new.', icon: 'squares-four' },
    loading: { title: 'Loading…', detail: 'Getting your work ready.', icon: 'circle-notch' },
    error: { title: 'Something went wrong', detail: 'We could not load this right now.', icon: 'warning-circle' },
};

/**
 * Render an empty state with an optional call-to-action.
 *
 * @param {{title?: string, detail?: string, icon?: string, actionLabel?: string, onAction?: Function}} [options]
 */
export function renderEmptyState({
    title = DEFAULT_COPY.empty.title,
    detail = DEFAULT_COPY.empty.detail,
    icon = DEFAULT_COPY.empty.icon,
    actionLabel,
    onAction,
} = {}) {
    return renderState('empty', { title, detail, icon, actionLabel, onAction });
}

/** Render a loading state (aria-busy, polite live status). */
export function renderLoadingState({
    title = DEFAULT_COPY.loading.title,
    detail = DEFAULT_COPY.loading.detail,
    message,
} = {}) {
    const root = renderState('loading', { title, detail: message || detail, icon: DEFAULT_COPY.loading.icon });
    root.setAttribute('aria-busy', 'true');
    return root;
}

/** Render an error state with Retry CTA and an assertive alert role. */
export function renderErrorState({
    title = DEFAULT_COPY.error.title,
    detail = DEFAULT_COPY.error.detail,
    icon = DEFAULT_COPY.error.icon,
    actionLabel = 'Retry',
    onAction,
} = {}) {
    return renderState('error', { title, detail, icon, actionLabel, onAction });
}

function renderState(kind, { title, detail, icon, actionLabel, onAction } = {}) {
    const root = document.createElement('div');
    root.className = `plexisuite-surface-state plexisuite-surface-${kind}`;
    root.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    root.dataset.surfaceState = kind;

    if (icon) {
        const symbol = surfaceIcon(icon, 'plexisuite-surface-icon');
        root.appendChild(symbol);
    }
    const heading = document.createElement('strong');
    heading.className = 'plexisuite-surface-title';
    heading.textContent = title || DEFAULT_COPY[kind].title;
    root.appendChild(heading);

    const copy = document.createElement('span');
    copy.className = 'plexisuite-surface-detail';
    copy.textContent = detail || DEFAULT_COPY[kind].detail;
    root.appendChild(copy);

    if (actionLabel && typeof onAction === 'function') {
        const action = document.createElement('button');
        action.type = 'button';
        action.className = `btn ${kind === 'error' ? 'btn-secondary' : 'btn-primary'}`;
        action.textContent = actionLabel;
        action.addEventListener('click', onAction);
        root.appendChild(action);
    }
    return root;
}

/** Replace a container's content with a single state; returns the new element. */
export function renderSurfaceState(container, kind = 'empty', options = {}) {
    if (!container || typeof container.replaceChildren !== 'function') return null;
    let element;
    if (kind === 'loading') element = renderLoadingState(options);
    else if (kind === 'error') element = renderErrorState(options);
    else element = renderEmptyState(options);
    container.replaceChildren(element);
    return element;
}

/**
 * Create one aria-live region for a surface. Repeated announcements replace
 * the text so screen readers speak the latest status without queuing.
 */
export function createAnnouncer({ politeness = 'polite' } = {}) {
    const element = typeof document !== 'undefined' ? document.createElement('div') : null;
    if (element) {
        element.className = 'plexisuite-surface-announcer';
        element.setAttribute('aria-live', politeness === 'assertive' ? 'assertive' : 'polite');
        element.setAttribute('role', 'status');
        element.setAttribute('aria-atomic', 'true');
    }
    let last = '';
    return {
        element,
        announce(message) {
            const text = String(message || '');
            if (!element || text === last) return;
            last = text;
            element.textContent = text;
        },
        clear() {
            last = '';
            if (element) element.textContent = '';
        },
    };
}

/** Convenience map of every surface state a launcher surface can display. */
export const SURFACE_STATES = Object.freeze(['empty', 'loading', 'error']);
