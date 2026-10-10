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

    /** Element that had focus when the menu opened, restored on hide(). */
    _previouslyFocused: null,

    /** Currently focused menu item, for roving arrow-key navigation. */
    _activeIndex: -1,

    /** True while a menu is open; gates the global keydown handler. */
    _isOpen: false,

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
        // Keyboard support. The menu is the primary surface for message,
        // member, channel and server actions and previously had none of this:
        // items were unfocusable divs with no role, so it was mouse-only.
        document.addEventListener('keydown', (e) => {
            if (!this._isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.hide();
                return;
            }
            if (e.key === 'Tab') {
                // A context menu is not in the tab order; Escape is the way out.
                e.preventDefault();
                this.hide();
                return;
            }
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' &&
                e.key !== 'Home' && e.key !== 'End') return;
            const focusable = this._getNavigableItems();
            if (focusable.length === 0) return;
            e.preventDefault();
            let next;
            if (e.key === 'ArrowDown') {
                next = this._activeIndex + 1 >= focusable.length ? 0 : this._activeIndex + 1;
            } else if (e.key === 'ArrowUp') {
                next = this._activeIndex <= 0 ? focusable.length - 1 : this._activeIndex - 1;
            } else if (e.key === 'Home') {
                next = 0;
            } else {
                next = focusable.length - 1;
            }
            this._activeIndex = next;
            focusable[next].focus();
        });
    },

    /**
     * Menu items that arrow-key navigation may land on. Loading placeholders
     * and separators are skipped.
     * @returns {HTMLElement[]}
     */
    _getNavigableItems() {
        if (!this.element) return [];
        return Array.from(
            this.element.querySelectorAll('.context-menu-item:not(.loading-item)'),
        );
    },

    /**
     * Show context menu
     * @param {number} x - X position
     * @param {number} y - Y position
     * @param {ContextMenuItem[]} items - Menu items
     */
    show(x, y, items) {
        if (!this.element) return;

        this._previouslyFocused = document.activeElement;
        this._isOpen = true;

        const itemsContainer = this.element.querySelector('.context-menu-items');
        // Rows are dispatched by their INDEX in `items`, not by their `action`
        // string. Actions are only unique by convention: the reaction hover
        // list renders one row per emoji all with `action: 'reaction'`, and the
        // old `items.find(i => i.action === action)` lookup always resolved to
        // the FIRST match, so clicking "🎉 3" toggled the "👍 1" row's reaction
        // instead. Indexing makes every row address its own handler regardless
        // of duplicate (or missing) action ids.
        itemsContainer.innerHTML = items.map((item, index) => {
            if (item.separator) {
                return '<div class="context-menu-separator" role="separator"></div>';
            }
            if (item.loading) {
                return `<div class="context-menu-item loading-item" role="menuitem" aria-disabled="true">${renderMenuLoading(item.label || 'Loading...')}</div>`;
            }
            const dangerClass = item.danger ? 'danger' : '';
            const iconClassAttr = item.iconClass ? ` ${window.escapeHtml(item.iconClass)}` : '';
            const iconHtml = item.icon ? `<i class="ph ph-${window.escapeHtml(item.icon)}${iconClassAttr}"></i>` : '';
            // role="menuitem" + tabindex="-1" makes the row reachable via the
            // roving arrow-key handler above without putting every item in the
            // document tab order.
            // `data-action` stays as a DOM/automation hook; `data-item-index`
            // is what the click handler resolves against.
            return `<div class="context-menu-item ${dangerClass}" role="menuitem" tabindex="-1" data-action="${window.escapeAttribute(item.action)}" data-item-index="${index}">${iconHtml}<span class="context-menu-label">${window.escapeHtml(item.label)}</span></div>`;
        }).join('');

        itemsContainer.querySelectorAll('.context-menu-item:not(.loading-item)').forEach(el => {
            el.addEventListener('click', () => {
                const index = Number.parseInt(el.dataset.itemIndex, 10);
                const item = Number.isInteger(index) ? items[index] : undefined;
                if (item && item.handler) item.handler();
                this.hide();
            });
        });

        this.element.setAttribute('role', 'menu');
        const container = this.element.querySelector('.context-menu-items');
        if (container) container.setAttribute('role', 'none');

        // Measure the rendered menu and clamp it against the actual viewport,
        // rather than assuming it is always 200x300. The old fixed guesses both
        // under-clamped (long menus ran off the right/bottom edge) and
        // over-clamped (short menus jumped far from the cursor).
        // Position against the menu's real measured size, not a fixed guess. The old
        // `innerWidth - 200` / `innerHeight - 300` constants clamped correctly
        // only for menus of exactly that size: a long menu overflowed the
        // bottom edge (unreachable items), and a short one was shoved far from
        // the cursor.
        this.element.style.left = '0px';
        this.element.style.top = '0px';
        this.element.classList.remove('hidden');
        // Measure the untransformed layout box. The entrance animation scales
        // the menu to 0.96 and shifts it up 4px, so getBoundingClientRect()
        // returned a shrunken box; placing the menu by that box then let the
        // settled menu grow past the cursor and swallow the very click that
        // opened it (Playwright: "<menu> intercepts pointer events").
        const menuWidth = this.element.offsetWidth;
        const menuHeight = this.element.offsetHeight;
        const margin = 8;

        // Place the menu beside the cursor with a real gap, never on top of it.
        //
        // The old code clamped against fixed 200x300 guesses: a long menu
        // overflowed the bottom edge and its lower items were unreachable,
        // while a short one was shoved far from the cursor. Measuring the
        // rendered menu fixes that.
        //
        // Measuring alone is not enough, and neither is flipping. This app
        // opens the status menu from a single click on the avatar and the
        // edit-profile dialog from a double-click on that same avatar, so a
        // menu whose corner lands exactly on the click point covers the
        // trigger's centre and swallows the second click -- Playwright reports
        // it as "<menu> intercepts pointer events", and a real user cannot
        // double-click their own avatar either. The `gap` keeps the cursor
        // outside the menu on whichever side it opens.
        const gap = 4;
        let left = x;
        let top;

        const roomBelow = window.innerHeight - y;
        const roomAbove = y;
        let openUp = roomAbove > roomBelow;
        if (Math.abs(roomAbove - roomBelow) < menuHeight) {
            // Neither side fits comfortably, so fall back to a stable rule
            // rather than one that flips on a few pixels of jitter.
            openUp = y > window.innerHeight / 2;
        }
        top = openUp ? y - menuHeight - gap : y + gap;

        if (left + menuWidth + gap > window.innerWidth) {
            left = x - menuWidth - gap;
        }
        left = Math.min(Math.max(left, margin), Math.max(margin, window.innerWidth - menuWidth - margin));
        top = Math.min(Math.max(top, margin), Math.max(margin, window.innerHeight - menuHeight - margin));

        this.element.style.left = `${left}px`;
        this.element.style.top = `${top}px`;

        // Move focus into the menu so the arrow keys have somewhere to start.
        const focusable = this._getNavigableItems();
        this._activeIndex = focusable.length > 0 ? 0 : -1;
        if (this._activeIndex === 0) focusable[0].focus();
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
        if (!this._isOpen) return;
        this._isOpen = false;
        this._activeIndex = -1;
        // Return focus to whatever opened the menu. Leaving focus on a now
        // hidden menu item dropped it on <body> and lost the user's place.
        const previous = this._previouslyFocused;
        this._previouslyFocused = null;
        if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
            previous.focus();
        }
    }
};

window.ContextMenu = ContextMenu;
export default ContextMenu;