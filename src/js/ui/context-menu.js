import { escapeHtml } from './sanitize.js';
import { escapeAttribute } from './sanitize.js';
import { renderMenuLoading } from './loading.js';

/**
 * Context menu item
 * @typedef {Object} ContextMenuItem
 * @property {string} [label] - Item label
 * @property {string} [action] - Action identifier
 * @property {Function} [handler] - Click handler
 * @property {boolean} [separator] - Is separator
 * @property {boolean} [loading] - Is loading
 * @property {boolean} [danger] - Is danger action
 * @property {string} [icon] - Phosphor icon name
 * @property {string} [iconClass] - Additional icon class
 */

/**
 * Context menu singleton
 * @type {Object}
 */
const ContextMenu = {
    element: null,

    /**
     * Initialize context menu
     */
    init() {
        this.element = document.getElementById('context-menu');
        document.addEventListener('click', () => this.hide());
        document.addEventListener('contextmenu', (e) => {
            if (!e.target.closest('.message') && !e.target.closest('.member-item') &&
                !e.target.closest('.channel-item') && !e.target.closest('.server-item')) {
                this.hide();
            }
        });
    },

    /**
     * Show context menu
     * @param {number} x - X position
     * @param {number} y - Y position
     * @param {ContextMenuItem[]} items - Menu items
     */
    show(x, y, items) {
        if (!this.element) return;

        const itemsContainer = this.element.querySelector('.context-menu-items');
        itemsContainer.innerHTML = items.map(item => {
            if (item.separator) {
                return '<div class="context-menu-separator"></div>';
            }
            if (item.loading) {
                return `<div class="context-menu-item loading-item">${renderMenuLoading(item.label || 'Loading...')}</div>`;
            }
            const dangerClass = item.danger ? 'danger' : '';
            const iconClassAttr = item.iconClass ? ` ${escapeHtml(item.iconClass)}` : '';
            const iconHtml = item.icon ? `<i class="ph ph-${escapeHtml(item.icon)}${iconClassAttr}"></i>` : '';
            return `<div class="context-menu-item ${dangerClass}" data-action="${escapeAttribute(item.action)}">${iconHtml}<span class="context-menu-label">${escapeHtml(item.label)}</span></div>`;
        }).join('');

        itemsContainer.querySelectorAll('.context-menu-item:not(.loading-item)').forEach(el => {
            el.addEventListener('click', () => {
                const action = el.dataset.action;
                const item = items.find(i => i.action === action);
                if (item && item.handler) item.handler();
                this.hide();
            });
        });

        this.element.style.left = `${Math.min(x, window.innerWidth - 200)}px`;
        this.element.style.top = `${Math.min(y, window.innerHeight - 300)}px`;
        this.element.classList.remove('hidden');
    },

    /**
     * Show loading context menu
     * @param {number} x - X position
     * @param {number} y - Y position
     * @param {string} [message='Loading...'] - Loading message
     */
    showLoading(x, y, message = 'Loading...') {
        this.show(x, y, [{ loading: true, label: message, action: 'loading' }]);
    },

    /**
     * Hide context menu
     */
    hide() {
        if (this.element) this.element.classList.add('hidden');
    }
};

window.ContextMenu = ContextMenu;
export default ContextMenu;