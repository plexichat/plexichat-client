// Keyboard operation for launcher context menus.
//
// The keyboard contract (arrows, Home/End, Enter, Escape, type-ahead) lives in
// a pure reducer so the tricky cases are testable without a DOM. The DOM
// helper below just wires that reducer to an existing menu's buttons.

import { captureFocusReturn } from '../apps/plexistash/focus-trap.js';

/**
 * Resolve a keypress against a menu.
 *
 * @param {string} key
 * @param {{labels?: string[], active?: number, buffer?: string}} state
 * @returns {{active: number, buffer: string, activate: boolean, close: boolean, preventDefault: boolean, stopPropagation: boolean}}
 */
export function resolveMenuKey(key, { labels = [], active = -1, buffer = '' } = {}) {
    const count = labels.length;
    const base = { active, buffer, activate: false, close: false, preventDefault: false, stopPropagation: false };
    if (count <= 0) return base;

    switch (key) {
        case 'ArrowDown':
            return { ...base, active: (active + 1 + count) % count, buffer: '', preventDefault: true };
        case 'ArrowUp':
            return { ...base, active: (active - 1 + count) % count, buffer: '', preventDefault: true };
        case 'Home':
            return { ...base, active: 0, buffer: '', preventDefault: true };
        case 'End':
            return { ...base, active: count - 1, buffer: '', preventDefault: true };
        case 'Enter':
        case ' ':
            return { ...base, activate: true, preventDefault: true };
        case 'Escape':
            return { ...base, close: true, preventDefault: true, stopPropagation: true };
        case 'Tab':
            return { ...base, close: true };
        default:
            break;
    }

    if (key.length === 1 && /\S/.test(key)) {
        const nextBuffer = `${buffer}${key}`.toLowerCase();
        const match = labels.findIndex((label) => String(label || '').trim().toLowerCase().startsWith(nextBuffer));
        return {
            ...base,
            active: match === -1 ? active : match,
            buffer: nextBuffer,
            preventDefault: match !== -1,
        };
    }
    return base;
}

function labelOf(element) {
    return (element.getAttribute('aria-label') || element.textContent || '').trim();
}

/**
 * Wire an existing menu to the keyboard reducer. Focus is moved with roving
 * tabindex; Escape/Tab restore focus to the opener (or a visible fallback).
 *
 * @returns {Function} cleanup
 */
export function makeMenuKeyboardOperable({
    menu,
    trigger,
    itemSelector = '[role="menuitem"], .plexistash-card-menu-item',
    onOpen,
    onClose,
} = {}) {
    if (!menu || !trigger) return () => {};
    menu.setAttribute('role', 'menu');

    const items = () => Array.from(menu.querySelectorAll(itemSelector)).filter((el) => (
        !el.hasAttribute('disabled')
        && el.getAttribute('aria-disabled') !== 'true'
        && el.getAttribute('aria-hidden') !== 'true'
    ));
    let active = -1;
    let buffer = '';
    let bufferTimer = null;
    // Capture the opener BEFORE focus moves into the menu and restore it on
    // close through the shared focus-return helper (same guard + fallback the
    // dialog/popover close paths use). A stale opener -- detached, hidden,
    // inert, disabled or display:none -- is never focused; the trigger is the
    // deterministic still-visible fallback and the helper falls through to
    // the first visible control in the body. No bare previous.focus().
    let restoreFocus = () => {};
    const captureOpener = () => { restoreFocus = captureFocusReturn(trigger); };

    const setActive = (index) => {
        const list = items();
        if (!list.length) return;
        active = (index + list.length) % list.length;
        list.forEach((el, i) => { el.tabIndex = i === active ? 0 : -1; });
        list[active].focus();
    };
    const open = () => {
        captureOpener();
        menu.hidden = false;
        trigger.setAttribute?.('aria-expanded', 'true');
        // Let the owner arm its own dismissal guard (e.g. the history Back
        // guard) on this keyboard reveal; the pointer path toggles `hidden`
        // in the caller and arms there instead. onClose already mirrors this
        // for Escape/Tab/activation closes driven by this helper.
        onOpen?.();
        setActive(0);
    };
    const close = () => {
        menu.hidden = true;
        trigger.setAttribute?.('aria-expanded', 'false');
        onClose?.();
        restoreFocus();
        restoreFocus = () => {};
    };

    const onTriggerKeydown = (event) => {
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open();
        }
    };
    // A pointer click opens this menu by toggling `hidden` in the caller,
    // which leaves focus on the trigger. The Escape / arrow listeners above
    // live on the menu, so a click-opened menu was effectively mouse-only:
    // keys went to the trigger and never reached the menu. Land focus on the
    // first item whenever the menu is visible without focus inside it; the
    // keyboard open path already focuses it and is a no-op here.
    const onTriggerClick = () => {
        if (menu.hidden || menu.contains(document.activeElement)) return;
        captureOpener();
        setActive(0);
    };
    const onMenuKeydown = (event) => {
        const list = items();
        if (!list.length) return;
        const result = resolveMenuKey(event.key, {
            labels: list.map(labelOf),
            active,
            buffer,
        });
        if (result.preventDefault) event.preventDefault();
        if (result.stopPropagation) event.stopPropagation();
        if (result.close) {
            close();
            return;
        }
        if (result.active !== active) setActive(result.active);
        active = result.active;
        buffer = result.buffer;
        if (result.buffer && bufferTimer) clearTimeout(bufferTimer);
        if (result.buffer) bufferTimer = setTimeout(() => { buffer = ''; }, 600);
        if (result.activate) {
            list[active]?.click();
            close();
        }
    };

    items().forEach((el) => {
        if (!el.hasAttribute('aria-label') && el.textContent) el.setAttribute('aria-label', labelOf(el));
        el.tabIndex = -1;
    });
    trigger.addEventListener('keydown', onTriggerKeydown);
    trigger.addEventListener('click', onTriggerClick);
    menu.addEventListener('keydown', onMenuKeydown);
    return () => {
        trigger.removeEventListener('keydown', onTriggerKeydown);
        trigger.removeEventListener('click', onTriggerClick);
        menu.removeEventListener('keydown', onMenuKeydown);
        if (bufferTimer) clearTimeout(bufferTimer);
    };
}

export { makeMenuKeyboardOperable as attachKeyboardMenu };
