// Lazy thumbnail loading for launcher item cards.
//
// Media thumbnails (image / video / audio / PDF) need a permission-checked
// signed URL and, for images, a decode before they can be painted. Doing that
// eagerly for every card in a large vault means hundreds of ticket + decode
// operations on a single render, even though most cards are far off-screen.
// This module defers all of that until a card is near the viewport (via an
// IntersectionObserver) and bounds how many decodes run at once, so the main
// thread stays responsive while a big grid is first painted and while it is
// scrolled.

import { isSafeWebUrl } from '../shared/url-guard.js';

export const DEFAULT_MAX_CONCURRENT_DECODES = 4;

/**
 * A FIFO promise queue that runs at most `limit` tasks concurrently. Tasks
 * added beyond the limit wait their turn, which keeps thumbnail work from
 * monopolising the main thread on a large render.
 *
 * @param {number} [limit]
 * @returns {{add: (task: Function) => Promise<any>, active: number, pending: number, size: number}}
 */
export function createBoundedQueue(limit = DEFAULT_MAX_CONCURRENT_DECODES) {
    const max = Math.max(1, Math.floor(Number(limit) || DEFAULT_MAX_CONCURRENT_DECODES));
    const waiting = [];
    let active = 0;

    function pump() {
        while (active < max && waiting.length) {
            const job = waiting.shift();
            active += 1;
            // Always go through a microtask so a synchronous throw is handled
            // exactly like a rejected promise and the slot is always released.
            Promise.resolve().then(job.task).then(job.resolve, job.reject).then(() => {
                active -= 1;
                pump();
            });
        }
    }

    return {
        add(task) {
            return new Promise((resolve, reject) => {
                waiting.push({ task, resolve, reject });
                pump();
            });
        },
        get active() { return active; },
        get pending() { return waiting.length; },
        get size() { return active + waiting.length; },
    };
}

let sharedQueue = null;
function sharedDecodeQueue() {
    if (!sharedQueue) sharedQueue = createBoundedQueue();
    return sharedQueue;
}

function isAttached(node) {
    return typeof document === 'undefined' || (typeof document.contains === 'function' && document.contains(node));
}

/**
 * Defer a thumbnail's URL resolution (and optional image decode) until `thumb`
 * is near the viewport. The media element is the first img/video/audio/embed
 * inside `thumb` (as built by createStashCardPreview). All work is routed
 * through a bounded queue so no more than `queue`'s limit of decodes overlap.
 *
 * Without IntersectionObserver the work is scheduled immediately but is still
 * bounded by the queue, so behaviour degrades gracefully.
 *
 * @param {HTMLElement} thumb
 * @param {string|number} itemId passed to resolveUrl
 * @param {(id: string|number) => Promise<string|null>} resolveUrl
 * @param {object} [options]
 * @returns {Function} cleanup — disconnect the observer and cancel pending work
 */
export function observeLazyThumbnail(thumb, itemId, resolveUrl, options = {}) {
    const {
        queue = sharedDecodeQueue(),
        Observer = (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null),
        root = null,
        rootMargin = '300px',
        decode = true,
    } = options;
    if (!thumb || typeof resolveUrl !== 'function') return () => {};
    const media = thumb.querySelector('img, video, audio, embed');
    if (!media) return () => {};

    let started = false;
    let cancelled = false;
    let observer = null;

    const load = () => {
        if (started || cancelled) return;
        started = true;
        thumb.classList.add('is-pending');
        void queue.add(async () => {
            if (cancelled || !isAttached(thumb)) return null;
            const url = await resolveUrl(itemId);
            // The resolved value comes from a signed-URL ticket response. Some
            // card previews are <embed>/<video> elements, so a poisoned response
            // must not be able to hand us a javascript: or data: URL for `src`.
            if (cancelled || !isSafeWebUrl(url, { allowBlob: true }) || !isAttached(thumb)) return null;
            media.src = url;
            thumb.classList.remove('is-pending');
            thumb.classList.add('is-loaded');
            if (decode && typeof media.decode === 'function') {
                try {
                    await media.decode();
                } catch {
                    // A decode can reject when a load is superseded; the image
                    // is still painted, so this is not an error worth surfacing.
                }
            }
            return url;
        }).catch(() => {});
    };

    if (!Observer) {
        load();
    } else {
        observer = new Observer((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer?.disconnect();
                observer = null;
                load();
            }
        }, { root, rootMargin });
        observer.observe(thumb);
    }

    return () => {
        cancelled = true;
        observer?.disconnect();
        observer = null;
    };
}
