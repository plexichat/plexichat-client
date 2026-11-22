/**
 * Accessibility wiring for the suite global search.
 *
 * Keeps result-count announcements and Escape-to-clear in one place so the
 * behaviour is identical on the standalone suite and the embedded launcher.
 */

import { formatResultCount } from './search.js';

/**
 * @param {{input: HTMLInputElement, getCount: Function, announce: Function,
 *   debounceMs?: number}} options
 */
export function wireSearchAnnouncements({
    input,
    getCount = () => 0,
    announce = () => {},
    debounceMs = 300,
} = {}) {
    const noop = { destroy() {}, announceNow() {} };
    if (!input) return noop;

    let timer = null;
    const cancelPending = () => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    };
    const announceNow = () => {
        cancelPending();
        const count = Number(getCount()) || 0;
        announce(formatResultCount(count));
    };
    const onInput = () => {
        cancelPending();
        if (typeof setTimeout !== 'function') {
            announceNow();
            return;
        }
        timer = setTimeout(announceNow, debounceMs);
    };
    const onKeydown = (event) => {
        if (event.key !== 'Escape' || !input.value) return;
        event.preventDefault();
        input.value = '';
        cancelPending();
        // Forward the clear to the launcher (and any other listeners) so the
        // filtered view resets together with the chrome input.
        const EventCtor = input.ownerDocument?.defaultView?.Event || Event;
        input.dispatchEvent(new EventCtor('input', { bubbles: true }));
        announce('Search cleared');
    };

    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeydown);
    return {
        announceNow,
        destroy() {
            cancelPending();
            input.removeEventListener('input', onInput);
            input.removeEventListener('keydown', onKeydown);
        },
    };
}
