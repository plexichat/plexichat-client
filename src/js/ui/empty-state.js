/**
 * Empty-state component with an icon, message and optional call-to-action.
 *
 * Returns a real DOM element with a `destroy()` method that removes the action
 * listener and the node. The icon is decorative (aria-hidden) while the title
 * and message form a single `role="status"` region.
 */

/**
 * @param {object} [options]
 * @param {Node|string} [options.icon='📭'] - Decorative icon (node or glyph).
 * @param {string} [options.title='Nothing here yet'] - Heading text.
 * @param {string} [options.message=''] - Supporting explanation.
 * @param {string} [options.actionLabel=''] - CTA button text; omit for no CTA.
 * @param {Function|null} [options.onAction=null] - Called with the click event.
 * @param {string} [options.className=''] - Extra root class.
 * @returns {HTMLElement & {destroy: Function, action: HTMLButtonElement|null}}
 */
export function createEmptyState(options = {}) {
    const {
        icon = '📭',
        title = 'Nothing here yet',
        message = '',
        actionLabel = '',
        onAction = null,
        className = '',
    } = options;

    const root = document.createElement('div');
    root.className = `pcx-empty-state ${className}`.trim();
    root.setAttribute('role', 'status');

    const iconEl = document.createElement('div');
    iconEl.className = 'pcx-empty-state-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    if (icon && typeof icon.nodeType === 'number' && typeof icon.appendChild === 'function') {
        iconEl.appendChild(icon);
    } else {
        iconEl.textContent = String(icon ?? '');
    }

    const titleEl = document.createElement('h3');
    titleEl.className = 'pcx-empty-state-title';
    titleEl.textContent = title;

    root.append(iconEl, titleEl);

    if (message) {
        const messageEl = document.createElement('p');
        messageEl.className = 'pcx-empty-state-message';
        messageEl.textContent = message;
        root.appendChild(messageEl);
    }

    let action = null;
    let handleClick = null;
    if (actionLabel) {
        action = document.createElement('button');
        action.type = 'button';
        action.className = 'btn btn-primary pcx-empty-state-action';
        action.textContent = actionLabel;
        if (typeof onAction === 'function') {
            handleClick = (event) => onAction(event);
            action.addEventListener('click', handleClick);
        }
        root.appendChild(action);
    }

    root.action = action;
    root.destroy = () => {
        if (action && handleClick) action.removeEventListener('click', handleClick);
        if (root.parentNode) root.parentNode.removeChild(root);
    };
    return root;
}
