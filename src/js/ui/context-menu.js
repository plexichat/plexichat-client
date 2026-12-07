import { renderSpinner } from './loading.js';

/**
 * Menu icons and icon classes end up in a `class` attribute. Keep them to the
 * identifier characters Phosphor classes actually use so a hostile value can
 * neither inject extra classes nor rely on an HTML escaper to stay inert.
 * @param {*} value
 * @returns {string}
 */
function sanitizeIconClasses(value) {
    return String(value ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .filter((token) => /^[a-zA-Z0-9_-]+$/.test(token))
        .join(' ');
}

/**
 * Stable key for the renderable part of a menu definition. Handlers are
 * deliberately excluded: they are closures (not JSON-serializable) and do not
 * affect the DOM. Click dispatch resolves against the *latest* items array via
 * `ContextMenu._currentItems`, so reusing rows for two byte-identical menus
 * that carry different handlers can never fire a stale / cross-user handler.
 *
 * @param {ContextMenuItem[]} items
 * @returns {string|null} null when the definition cannot be keyed, which falls
 *  back to the always-rebuild path.
 */
function menuRenderKey(items) {
    if (!Array.isArray(items)) return null;
    try {
        return JSON.stringify(items.map((item) => ({
            separator: !!item?.separator,
            loading: !!item?.loading,
            danger: !!item?.danger,
            label: item?.label == null ? '' : String(item.label),
            action: item?.action == null ? '' : String(item.action),
            icon: item?.icon ? String(item.icon) : '',
            iconClass: item?.iconClass ? String(item.iconClass) : '',
            // Submenu children are part of the rendered definition: two menus
            // whose parents look alike but whose children differ must never
            // share a cached render (their rows dispatch different handlers).
            ...(Array.isArray(item?.children) && item.children.length > 0
                ? {
                    children: item.children.map((child) => ({
                        label: child?.label == null ? '' : String(child.label),
                        action: child?.action == null ? '' : String(child.action),
                    })),
                }
                : {}),
        })));
    } catch {
        // A hostile value threw while being stringified. Rebuild unconditionally
        // rather than risk an incorrect cache hit.
        return null;
    }
}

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
 * @property {ContextMenuItem[]} [children] - Submenu items; activating the row
 *   opens them as a nested menu instead of running a handler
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

    /** Latest item definition; row clicks always resolve against this. */
    _currentItems: null,

    /**
     * Memoized render. One key + the container it belongs to (bounded state:
     * never more than one cached render, so this cannot grow without limit).
     */
    _cachedKey: null,
    _cachedContainer: null,
    _cachedFirstChild: null,
    _cachedChildCount: -1,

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
            if (e.key === 'Enter' || e.key === ' ') {
                // Rows are <div role="menuitem"> elements: unlike native
                // buttons they never synthesize a click from Enter/Space, so
                // without this keyboard users could reach an action with the
                // arrow keys but could not activate it. Activate only when one
                // of OUR rows still holds focus, never a key typed elsewhere.
                const row = this._getNavigableItems()[this._activeIndex];
                if (!row || document.activeElement !== row) return;
                e.preventDefault();
                e.stopPropagation();
                this._activateRow(row);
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
     * Run a rendered row's handler and close the menu. Shared by pointer
     * clicks and Enter/Space so both activation paths resolve the row index
     * against the latest definition (a reused row may now belong to a
     * different message/user than the one that built it).
     * @param {HTMLElement} row
     */
    _activateRow(row) {
        const itemIndex = Number.parseInt(row?.dataset?.itemIndex, 10);
        const resolved = Number.isInteger(itemIndex) ? this._currentItems?.[itemIndex] : undefined;
        // Close the menu and hand focus back to its opener BEFORE running the
        // action. Message/member/channel actions routinely open a dialog
        // (Bookmark, Forward, Report, Pinned messages ...), and openModal()
        // captures document.activeElement as that dialog's opener. Running the
        // handler first meant it captured the now-hidden menu row: closing the
        // dialog then tried to restore focus to a stale, CSS-hidden menuitem
        // instead of the control the user actually invoked the menu from.
        // Resolve the handler against _currentItems first, then hide, then run.
        // A row with submenu children opens the nested menu beside this row
        // instead of closing: show() keeps the original opener as the focus
        // restore target because focus is inside this menu (see show()).
        if (resolved && Array.isArray(resolved.children) && resolved.children.length > 0) {
            const rect = typeof row.getBoundingClientRect === 'function'
                ? row.getBoundingClientRect()
                : null;
            const subX = rect ? rect.right : 0;
            const subY = rect ? rect.top : 0;
            this.show(subX, subY, resolved.children);
            return;
        }
        this.hide();
        if (resolved && resolved.handler) resolved.handler();
    },

    /**
     * Show context menu
     * @param {number} x - X position
     * @param {number} y - Y position
     * @param {ContextMenuItem[]} items - Menu items
     */
    show(x, y, items) {
        if (!this.element) return;

        // A keyboard invocation can dispatch both a keydown (Shift+F10 / Menu
        // key) and a native contextmenu event, and a held key auto-repeats. A
        // second show() while the menu is open used to overwrite
        // _previouslyFocused with a menu row -- focus had already moved into
        // the menu -- so Escape/Tab then restored focus to a hidden row instead
        // of the invoking control. Remember the opener only when focus is
        // outside this menu; a row inside the menu can never be its invoker.
        const active = document.activeElement;
        if (!this._isOpen || !this.element.contains(active)) {
            this._previouslyFocused = active;
        }
        this._isOpen = true;
        // Rows resolve their handler against this reference on click. Keeping
        // it current is what makes a reused DOM tree safe across menus that
        // look identical but belong to different users/messages.
        this._currentItems = items;

        const itemsContainer = this.element.querySelector('.context-menu-items');
        const key = menuRenderKey(items);
        // Reuse the previous render only when the definition is byte-identical
        // AND those nodes are still the container's children. Anchoring to the
        // container (and its first child) prevents stale/cross-menu state when
        // the menu is remounted or the container is repopulated elsewhere.
        const canReuse = key !== null &&
            this._cachedKey === key &&
            this._cachedContainer === itemsContainer &&
            (this._cachedFirstChild
                ? this._cachedFirstChild.parentNode === itemsContainer
                : itemsContainer.childNodes.length === 0) &&
            itemsContainer.childNodes.length === this._cachedChildCount;

        // On a cache hit skip both the teardown and the rebuild below; the
        // mounted rows are byte-identical to what this definition renders.
        if (!canReuse) itemsContainer.replaceChildren();

        // Rows are dispatched by their INDEX in `items`, not by their `action`
        // string. Actions are only unique by convention: the reaction hover
        // list renders one row per emoji all with `action: 'reaction'`, and the
        // old `items.find(i => i.action === action)` lookup always resolved to
        // the FIRST match, so clicking "🎉 3" toggled the "👍 1" row's reaction
        // instead. Indexing makes every row address its own handler regardless
        // of duplicate (or missing) action ids.
        // SECURITY: build rows with DOM APIs and textContent instead of an
        // innerHTML template. Labels, icons, actions and icon classes come from
        // messages, usernames and server metadata. The old template escaped them
        // through the mutable `window.escapeHtml` / `window.escapeAttribute`
        // bridges; when a bridge was absent or clobbered (DOM clobbering) the
        // unescaped value was parsed as markup and could inject event handlers.
        // Constructing nodes removes that parsing step entirely.
        (canReuse ? [] : items).forEach((item, index) => {
            if (item.separator) {
                const separator = document.createElement('div');
                separator.className = 'context-menu-separator';
                separator.setAttribute('role', 'separator');
                itemsContainer.appendChild(separator);
                return;
            }

            const row = document.createElement('div');
            // role="menuitem" + tabindex="-1" makes the row reachable via the
            // roving arrow-key handler above without putting every item in the
            // document tab order.
            row.className = `context-menu-item${item.danger ? ' danger' : ''}`;
            row.setAttribute('role', 'menuitem');
            row.tabIndex = -1;

            if (item.loading) {
                row.classList.add('loading-item');
                row.setAttribute('aria-disabled', 'true');
                // The spinner markup is a constant from our own code. The
                // caller-supplied label is applied with textContent so it can
                // never be parsed as HTML.
                const bar = document.createElement('div');
                bar.className = 'pcx-loading-bar pcx-menu-loading';
                const spinnerHolder = document.createElement('span');
                spinnerHolder.innerHTML = renderSpinner('sm', 'morph');
                bar.appendChild(spinnerHolder);
                const message = document.createElement('span');
                message.className = 'pcx-loading-message';
                message.textContent = item.label || 'Loading...';
                bar.appendChild(message);
                row.appendChild(bar);
                itemsContainer.appendChild(row);
                return;
            }

            // `data-action` stays as a DOM/automation hook; `data-item-index`
            // is what the click handler resolves against. Setting them through
            // the DOM API makes attribute breakouts impossible.
            row.dataset.action = item.action == null ? '' : String(item.action);
            row.dataset.itemIndex = String(index);

            if (item.icon) {
                const icon = document.createElement('i');
                const classes = sanitizeIconClasses(item.icon);
                const extra = item.iconClass ? ` ${sanitizeIconClasses(item.iconClass)}`.trimEnd() : '';
                icon.className = `ph${classes ? ` ph-${classes}` : ''}${extra}`;
                row.appendChild(icon);
            }

            const label = document.createElement('span');
            label.className = 'context-menu-label';
            label.textContent = item.label == null ? '' : String(item.label);
            row.appendChild(label);

            // Submenu parent: a caret advertises the nested items, and hovering
            // the row opens them beside it (click/Enter reach the same path
            // through _activateRow, which resolves against _currentItems).
            if (Array.isArray(item.children) && item.children.length > 0) {
                row.classList.add('has-submenu');
                row.setAttribute('aria-haspopup', 'menu');
                const caret = document.createElement('i');
                caret.className = 'ph ph-caret-right context-menu-submenu-caret';
                caret.setAttribute('aria-hidden', 'true');
                row.appendChild(caret);
                row.addEventListener('mouseenter', () => this._activateRow(row));
            } else {
                // Hover and keyboard selection must agree on the target row.
                // :hover styling alone left _activeIndex (and real focus, which
                // Enter/Space activate) on the stale arrow-key row, so Enter
                // fired that row while the pointer was on another, and
                // ArrowDown resumed from the stale index. Sync both to the
                // hovered row -- resolving its position among navigable rows
                // at hover time (dataset.itemIndex also counts separators,
                // and a cached render may be reused for a later menu).
                // Mirrors the slash-composer popup's mouseenter handling.
                row.addEventListener('mouseenter', () => {
                    if (!this._isOpen) return;
                    const index = this._getNavigableItems().indexOf(row);
                    if (index === -1) return;
                    this._activeIndex = index;
                    if (typeof row.focus === 'function') row.focus();
                });
            }

            row.addEventListener('click', () => this._activateRow(row));

            itemsContainer.appendChild(row);
        });

        if (!canReuse && key !== null) {
            this._cachedKey = key;
            this._cachedContainer = itemsContainer;
            this._cachedFirstChild = itemsContainer.firstChild;
            this._cachedChildCount = itemsContainer.childNodes.length;
        }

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
        // bottom edge and its lower items were unreachable, and a short one was
        // shoved far from the cursor.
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
        // Restore only while the menu still owns focus: clicking another
        // control focuses it on mousedown, before the click bubbles to the
        // document listener that dismisses the menu. Unconditionally
        // refocusing the opener then yanked focus back from the control the
        // user had just clicked (e.g. the composer), making it unusable.
        const previous = this._previouslyFocused;
        this._previouslyFocused = null;
        const active = document.activeElement;
        const menuOwnsFocus = !active || active === document.body
            || active === document.documentElement
            || (this.element && this.element.contains(active));
        if (menuOwnsFocus && previous && typeof previous.focus === 'function'
            && document.contains(previous)) {
            previous.focus();
        }
    }
};

window.ContextMenu = ContextMenu;
export default ContextMenu;
