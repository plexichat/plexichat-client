/**
 * Plexichat UI Utilities - Emoji and Sticker pickers
 */

import { renderMenuLoading } from './loading.js';
import { getAuthenticatedMediaUrl } from './media.js';
import { escapeAttribute, escapeHtml, sanitizeUrl } from './sanitize.js';
// The emoji/sticker pickers are trigger-toggled popovers with the same
// open/close shape as the notifications dropdown and the user-tools menu,
// but they never registered with the shared history-dismiss guard: with a
// picker open, browser/Android Back replayed the channel entry underneath
// it instead of closing the picker. Opening arms the guard and every close
// path (Escape, selection, outside click, channel switch) funnels through
// hide(), which unregisters through the same key.
import { registerHistoryDismiss, unregisterHistoryDismiss } from './history-dismiss.js';

// Emoji/sticker names, ids and URLs are server-controlled. Escape and URL-gate
// them with the statically imported helpers, never through the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl` bridges:
// those can be replaced (DOM clobbering or another script) with identity
// functions, which turned each of the innerHTML templates below into a
// stored-XSS sink.

/**
 * Bounded LRU memo for the picker's pure render derivations.
 *
 * `EmojiPicker._renderPicker()` rebuilds the entire category grid on every
 * open, tab click and emoji-list update. For the static unicode categories
 * that means re-escaping hundreds of emoji strings on every render — pure,
 * repeated work whose result depends only on the category name. `_renderTabs()`
 * rebuilds the tab list just as often. Cache the already-escaped HTML in a
 * fixed-size LRU so hot categories keep hitting: the statically imported
 * escapers still run in full on every miss (so a replaced `window.*` bridge
 * cannot re-open an XSS sink), and the hard entry cap keeps the cache from
 * growing with server-controlled category data.
 */
export const PICKER_HTML_CACHE_CAP = 16;
export const pickerHtmlCache = new Map();

/**
 * Bounded LRU memoizer. `cache` is a Map used as an insertion-ordered LRU:
 * hits refresh recency, misses evict the least-recently-used entry at the cap.
 * `compute` is called only on a miss and its (already-validated) result is
 * cached. `key` must encode every input that affects the result.
 */
export function memoPickerHtml(key, compute) {
    if (pickerHtmlCache.has(key)) {
        const html = pickerHtmlCache.get(key);
        // Refresh recency without changing the (immutable) cached value.
        pickerHtmlCache.delete(key);
        pickerHtmlCache.set(key, html);
        return html;
    }
    const html = compute();
    if (pickerHtmlCache.size >= PICKER_HTML_CACHE_CAP) {
        const oldest = pickerHtmlCache.keys().next().value;
        if (oldest !== undefined) pickerHtmlCache.delete(oldest);
    }
    pickerHtmlCache.set(key, html);
    return html;
}

/** Test/maintenance helper: drop every memoized picker HTML fragment. */
export function clearPickerHtmlCache() {
    pickerHtmlCache.clear();
}

/**
 * Hard cap on the number of server-controlled rows a picker may mount in one
 * render. Emoji/sticker metadata reaches the client from REST *and* from the
 * `GUILD_EMOJIS_UPDATE` / `GUILD_STICKERS_UPDATE` gateway events; neither is a
 * trusted bound. Without a client-side ceiling a hostile or misconfigured
 * server can force synchronous construction and insertion of an arbitrarily
 * large innerHTML string on every open, tab click and list update, freezing
 * the UI and exhausting memory. The static unicode categories are fixed-size
 * and already memoized, so only the server-fed lists need capping. The server's
 * own limits (tens of emojis, ~100 stickers per pack) sit well under this.
 */
export const PICKER_MAX_ITEMS = 500;

/** Return at most `PICKER_MAX_ITEMS` rows of a server-fed list. */
export function capPickerItems(items) {
    return Array.isArray(items) ? items.slice(0, PICKER_MAX_ITEMS) : [];
}

/**
 * Mirror the picker's open state onto the control that opened it. The composer
 * emoji/sticker buttons are plain <button>s: without aria-haspopup / aria-expanded
 * a screen reader cannot tell that they open a popup, or whether it is still
 * open. The opener is captured on show() as the focus-return target, so it is
 * also the element every close path (Escape, selection, outside click) updates
 * here.
 */
export function setPickerTriggerExpanded(opener, expanded, controlsId) {
    if (!opener || typeof opener.setAttribute !== 'function') return;
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    // Keep the popup relationship in lockstep with the controlled region's
    // stable id on every paint (open and close), so a re-rendered region can
    // never leave a stale aria-controls reference behind.
    if (typeof controlsId === 'string' && controlsId) {
        opener.setAttribute('aria-controls', controlsId);
    }
}

/**
 * Roving-tabindex keyboard navigation for a flat picker-item grid.
 *
 * The emoji items are plain <div>s (one per emoji), so they get a single tab
 * stop (the first item carries tabindex=0) and arrow keys / Home / End move
 * that stop and focus the target. Enter / Space report the focused index so
 * the caller can run the item's selection callback. Pure and item-agnostic:
 * callers pass the rendered elements and the key name, which keeps it
 * testable without a DOM.
 *
 * @param {Array} items rendered item elements (getAttribute/setAttribute/focus)
 * @param {string} key event.key
 * @returns {{handled: boolean, activeIndex: number, activateIndex: number}}
 */
export function handlePickerGridKeydown(items, key) {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) return { handled: false, activeIndex: -1, activateIndex: -1 };

    let active = list.findIndex((item) => item?.getAttribute?.('tabindex') === '0');
    if (active < 0) active = 0;

    const moveTo = (index) => {
        active = index;
        list.forEach((item, i) => {
            item?.setAttribute?.('tabindex', i === index ? '0' : '-1');
        });
        list[active]?.focus?.();
    };

    switch (key) {
        case 'ArrowRight':
        case 'ArrowDown':
            moveTo((active + 1) % list.length);
            return { handled: true, activeIndex: active, activateIndex: -1 };
        case 'ArrowLeft':
        case 'ArrowUp':
            moveTo((active - 1 + list.length) % list.length);
            return { handled: true, activeIndex: active, activateIndex: -1 };
        case 'Home':
            moveTo(0);
            return { handled: true, activeIndex: active, activateIndex: -1 };
        case 'End':
            moveTo(list.length - 1);
            return { handled: true, activeIndex: active, activateIndex: -1 };
        case 'Enter':
        case ' ':
            return { handled: true, activeIndex: active, activateIndex: active };
        default:
            return { handled: false, activeIndex: active, activateIndex: -1 };
    }
}

/**
 * Box of the part of the page the user can actually see.
 *
 * The on-screen keyboard shrinks only the visual viewport: mobile.js measures
 * that overlap, publishes it as --keyboard-height and flags
 * body.keyboard-visible, while window.innerHeight keeps the layout height. A
 * fixed picker clamped against the layout viewport can therefore be parked
 * behind the keyboard. Prefer the visual viewport when the engine exposes a
 * usable size, and fall back to the layout viewport (the previous behaviour)
 * otherwise.
 * @returns {{width: number, height: number}}
 */
export function pickerViewport() {
    const view = typeof window !== 'undefined' ? window : {};
    const visual = view.visualViewport;
    const width = Number(visual?.width) > 0 ? Number(visual.width) : Number(view.innerWidth) || 0;
    const height = Number(visual?.height) > 0 ? Number(visual.height) : Number(view.innerHeight) || 0;
    return { width, height };
}

/**
 * Place one of the fixed emoji/sticker popovers next to its trigger at
 * (x, y), clamped into the visible viewport.
 *
 * Both pickers share this so their geometry cannot drift: the panel opens
 * above the trigger when it fits, flips below when it does not, and is then
 * pulled back inside the box. With the on-screen keyboard open that box is the
 * visual viewport above it (see pickerViewport), not the full layout viewport.
 * @param {{style: Object}} element popover element
 * @param {number} x trigger left in viewport coordinates
 * @param {number} y trigger top in viewport coordinates
 * @param {number} pickerWidth preferred popover width
 * @param {number} pickerHeight preferred popover height
 */
export function positionPicker(element, x, y, pickerWidth, pickerHeight) {
    const viewport = pickerViewport();
    const width = Math.max(0, Math.min(pickerWidth, viewport.width - 20));
    const height = Math.max(0, Math.min(pickerHeight, viewport.height - 20));

    let left = x;
    let top = y - height - 10; // Default: above the trigger

    // If off-screen top, show below the trigger instead
    if (top < 10) top = y + 20; // 20px offset for the trigger itself

    // If off-screen right, shift left
    if (left + width > viewport.width - 10) left = viewport.width - width - 10;

    // If off-screen bottom (after shift), shift up
    if (top + height > viewport.height - 10) top = viewport.height - height - 10;

    // Ensure we don't go off the top/left edge at all
    left = Math.max(10, left);
    top = Math.max(10, top);

    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
}

export const EmojiPicker = {
    element: null,
    callback: null,
    serverEmojis: [],
    currentServerId: null,
    currentCategory: 'Smileys',
    loadingServerEmojis: false,
    /** Monotonic id of the latest loadServerEmojis() call; older responses are dropped. */
    _serverEmojisRequest: 0,
    /** Pending show() frame; hide() cancels it so a dismissal between
        show() and the frame cannot be undone when the frame fires. */
    _showFrame: null,
    /** Document-level Escape fallback, kept across repeated listener setup. */
    _onDocumentKeydown: null,
    unicodeEmojis: {
        'Smileys': ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😯', '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖'],
        'Gestures': ['👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁️', '👅', '👄'],
        'People': ['👶', '👧', '🧒', '👦', '👩', '🧑', '👨', '👩‍🦱', '🧑‍🦱', '👨‍🦱', '👩‍🦰', '🧑‍🦰', '👨‍🦰', '👱‍♀️', '👱', '👱‍♂️', '👩‍🦳', '🧑‍🦲', '👨‍🦳', '👵', '🧓', '👴', '👲', '👳‍♀️', '👳', '👳‍♂️', '🧕', '👮‍♀️', '👮', '👮‍♂️', '👷‍♀️', '👷', '👷‍♂️', '💂‍♀️', '💂', '💂‍♂️', '🕵️‍♀️', '🕵️', '🕵️‍♂️', '👩‍⚕️', '🧑‍⚕️', '👨‍⚕️', '👩‍🌾', '🧑‍🌾', '👨‍🌾', '👩‍🍳', '🧑‍🍳', '👨‍🍳', '👩‍🎓', '🧑‍🎓', '👨‍🎓', '👩‍🎤', '🧑‍🎤', '👨‍🎤', '👩‍🏫', '🧑‍🏫', '👨‍🏫', '👩‍🏭', '🧑‍🏭', '👨‍🏭', '👩‍💻', '🧑‍💻', '👨‍💻', '👩‍💼', '🧑‍💼', '👨‍💼', '👩‍🔧', '🧑‍🔧', '👨‍🔧', '👩‍🔬', '🧑‍🔬', '👨‍🔬', '👩‍🎨', '🧑‍🎨', '👨‍🎨', '👩‍🚒', '🧑‍🚒', '👨‍🚒', '👩‍✈️', '🧑‍✈️', '👨‍✈️', '👩‍🚀', '🧑‍🚀', '👨‍🚀', '👩‍⚖️', '🧑‍⚖️', '👨‍⚖️', '👰', '🤵', '👸', '🤴', '🥷', '🦸‍♀️', '🦸', '🦸‍♂️', '🦹‍♀️', '🦹', '🦹‍♂️', '🤶', '🎅', '🧙‍♀️', '🧙', '🧙‍♂️', '🧝‍♀️', '🧝', '🧝‍♂️', '🧛‍♀️', '🧛', '🧛‍♂️', '🧟‍♀️', '🧟', '🧟‍♂️', '🧞‍♀️', '🧞', '🧞‍♂️', '🧜‍♀️', '🧜', '🧜‍♂️', '🧚‍♀️', '🧚', '🧚‍♂️', '👼', '🤰', '🤱', '👩‍🍼', '🧑‍🍼', '👨‍🍼'],
        'Nature': ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐽', '🐸', '🐵', '🙈', '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪱', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🪲', '🪳', '🕷️', '🕸️', '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🐆', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🐫', '🦒', '🦘', '🦬', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐕‍🦺', '🐈', '🐈‍⬛', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊️', '🐇', '🦝', '🦨', '🦡', '🦫', '🦦', '🦥', '🐁', '🐀', '🐿️', '🦔', '🐾', '🐉', '🐲', '🌵', '🎄', '🌲', '🌳', '🌴', '🌱', '🌿', '☘️', '🍀', '🎍', '🪴', '🎋', '🍃', '🍂', '🍁', '🍄', '🐚', '🪨', '🌾', '💐', '🌷', '🌹', '🥀', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌛', '🌜', '🌚', '🌕', '🌖', '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌙', '🌎', '🌍', '🌏', '🪐', '💫', '⭐', '🌟', '✨', '⚡', '☄️', '💥', '🔥', '🌪️', '🌈', '☀️', '🌤️', '⛅', '🌥️', '☁️', '🌦️', '🌧️', '⛈️', '🌩️', '🌨️', '❄️', '☃️', '⛄', '🌬️', '💨', '💧', '💦', '☔', '☂️', '🌊', '🌫️'],
        'Food': ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🫑', '🌽', '🥕', '🫒', '🧄', '🧅', '🍄', '🥜', '🫘', '🌰', '🍞', '🥐', '🥖', '🫓', '🥨', '🥯', '🥞', '🧇', '🧀', '🍖', '🍗', '🥩', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🫔', '🥙', '🧆', '🥚', '🍳', '🥘', '🍲', '🫕', '🥣', '🥗', '🍿', '🧈', '🧂', '🥫', '🍱', '🍘', '🍙', '🍚', '🍛', '🍜', '🍝', '🍠', '🍢', '🍣', '🍤', '🍥', '🥮', '🍡', '🥟', '🥠', '🥡', '🦀', '🦞', '🦐', '🦑', '🍦', '🍧', '🍨', '🍩', '🍪', '🎂', '🍰', '🧁', '🥧', '🍫', '🍬', '🍭', '🍮', '🍯', '🍼', '🥛', '☕', '🫖', '🍵', '🍶', '🍾', '🍷', '🍸', '🍹', '🍺', '🍻', '🥂', '🥃', '🥤', '🧋', '🧃', '🧉', '🧊', '🥢', '🍽️', '🍴', '🥄', '🫙'],
        'Activities': ['🎃', '🎄', '🎆', '🎇', '🧨', '✨', '🎈', '🎉', '🎊', '🎋', '🎍', '🎎', '🎏', '🎐', '🎑', '🧧', '🎀', '🎁', '🎗️', '🎟️', '🎫', '🎖️', '🏆', '🏅', '🥇', '🥈', '🥉', '⚽', '⚾', '🥎', '🏀', '🏐', '🏈', '🏉', '🎾', '🏸', '🏒', '🏑', '🏏', '🥍', '🏹', '🎣', '🤿', '🥊', '🥋', '⛸️', '🎿', '🛷', '🥌', '🎯', '🪀', '🪁', '🎮', '🕹️', '🎰', '🎲', '🧩', '🧸', '🪅', '🪩', '🪆', '🎨', '🖼️', '🧵', '🪡', '🧶', '🎹', '🥁', '🪘', '🎷', '🎺', '🎸', '🪕', '🎻', '🪗', '🎬', '🎤', '🎧', '📻', '♟️', '🎳'],
        'Travel': ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🛵', '🏍️', '🛺', '🚲', '🛴', '🛹', '🛼', '⛽', '🚨', '🚥', '🚦', '🛑', '🚧', '⚓', '⛵', '🚤', '🛳️', '⛴️', '🚢', '✈️', '🛩️', '🛫', '🛬', '🪂', '💺', '🚁', '🚟', '🚠', '🚡', '🚀', '🛸', '🛰️', '🌠', '🌌', '🗺️', '🗿', '🗽', '🗼', '🏰', '🏯', '🏟️', '🎡', '🎢', '🎠', '⛲', '🏖️', '🏝️', '🏜️', '🌋', '⛰️', '🏔️', '🛤️', '🛣️', '🗾', '🎑', '🏞️', '🌅', '🌄', '🌠', '🎇', '🎆', '🌇', '🌆', '🌃', '🌌', '🌉', '🌁'],
        'Objects': ['⌚', '📱', '📲', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '🕹️', '🗜️', '💽', '💾', '💿', '📀', '📼', '📷', '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠', '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️', '⏲️', '⏰', '🕰️', '⌛', '⏳', '📡', '🔋', '🔌', '💡', '🔦', '🕯️', '🪔', '🧯', '🛢️', '💸', '💵', '💴', '💶', '💷', '🪙', '💰', '💳', '💎', '⚖️', '🪜', '🧰', '🪛', '🔧', '🔨', '⚒️', '🛠️', '⛏️', '🪚', '🔩', '⚙️', '🪝', '🧱', '⛓️', '🧲', '🔫', '💣', '🪓', '🔪', '🗡️', '⚔️', '🛡️', '⚰️', '🪦', '⚱️', '🏺', '🔮', '📿', '🧿', '💈', '⚗️', '🔭', '🔬', '🕳️', '🩹', '🩺', '💊', '💉', '🩸', '🧬', '🦠', '🧫', '🧪', '🌡️', '🧹', '🪠', '🧺', '🧻', '🚽', '🚰', '🚿', '🛁', '🛀', '🧼', '🪥', '🪒', '🧽', '🪣', '🧴', '🛎️', '🔑', '🗝️', '🚪', '🪑', '🛋️', '🛏️', '🛌', '🖼️', '🪞', '🪟', '🛍️', '🛒', '✉️', '📩', '📨', '📧', '💌', '📥', '📤', '📦', '🏷️', '🪧', '📪', '📫', '📬', '📭', '📮', '📯', '📜', '📃', '📄', '📑', '📊', '📈', '📉', '🗒️', '🗓️', '📆', '📅', '🗑️', '📇', '🗃️', '🗳️', '🗄️', '📋', '📁', '📂', '🗂️', '🗞️', '📰', '📓', '📔', '📒', '📕', '📗', '📘', '📙', '📚', '📖', '🔖', '🧷', '🔗', '📎', '🖇️', '📐', '📏', '🧮', '📌', '📍', '🚩', '🎌', '🏳️', '🏴', '🏴‍☠️', '🔐', '🔒', '🔓', '🔏', '🖊️', '🖋️', '✒️', '📝', '✏️', '🖍️', '🖌️', '🔍', '🔎'],
        'Symbols': ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎', '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞', '📵', '🚭', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ', '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚼', '⚧️', '🚻', '🚮', '🎦', '📶', '🈁', '🔣', 'ℹ️', '🔤', '🔡', '🔠', '🆖', '🆗', '🆙', '🆒', '🆕', '🆓', '0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟', '🔢', '#️⃣', '*️⃣', '⏏️', '▶️', '⏸️', '⏯️', '⏹️', '⏺️', '⏭️', '⏮️', '⏩', '⏪', '⏫', '⏬', '◀️', '🔼', '🔽', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '↪️', '↩️', '⤴️', '⤵️', '🔀', '🔁', '🔂', '🔄', '🔃', '🎵', '🎶', '➕', '➖', '➗', '✖️', '♾️', '💲', '💱', '™️', '©️', '®️', '🔚', '🔙', '🔛', '🔝', '🔜', '〰️', '➰', '➿', '✔️', '☑️', '🔘', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔺', '🔻', '🔸', '🔹', '🔶', '🔷', '🔳', '🔲', '▪️', '▫️', '◾️', '◽️', '◼️', '◻️', '🟫', '🟪', '🟥', '🟧', '🟨', '🟩', '🟦']
    },

    init() {
        this.element = document.getElementById('emoji-picker');
        if (!this.element) return;

        // The panel is a popup, not part of the composer's reading order.
        // Give it a dialog role and a name so focus landing here on open is
        // announced instead of reading as an unlabelled <div>.
        this.element.setAttribute('role', 'dialog');
        this.element.setAttribute('aria-label', 'Emoji picker');

        // Ensure proper HTML structure
        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="emoji-category-tabs"></div>
            </div>
            <div id="emoji-grid" class="emoji-grid"></div>
        `;

        this._renderTabs();
        this._renderPicker();
        this._setupEventListeners();
    },

    /**
     * Keep the active category pointing at a tab that is actually rendered.
     * A server emoji load can settle with no emojis (an empty list, a failed
     * request, or a reset), which drops the "Server" tab. Leaving
     * currentCategory on it then painted an empty grid with no selected tab
     * and no roving tab stop, so focus never entered the picker and the
     * unicode categories were unreachable from the keyboard.
     */
    _reconcileCategory() {
        const hasServer = this.serverEmojis.length > 0;
        const categories = hasServer
            ? ['Server', ...Object.keys(this.unicodeEmojis)]
            : Object.keys(this.unicodeEmojis);
        if (!categories.includes(this.currentCategory)) {
            this.currentCategory = categories[0] || 'Smileys';
        }
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('emoji-category-tabs');
        if (!tabsContainer) return;

        // Replacing the strip's innerHTML destroys the focused tab node. When
        // the active category empties while its tab has focus - an async
        // server emoji load settling empty, or a gateway update removing every
        // server emoji - _reconcileCategory() picks another category and the
        // focused node is gone: focus fell back to <body>, ejecting the
        // keyboard user from the picker mid-navigation. Remember whether focus
        // was in the strip and put it back on the rebuilt active tab.
        const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
        const focusedTab = activeElement && typeof activeElement.closest === 'function' ? activeElement.closest('.emoji-tab') : null;
        const hadTabFocus = !!(focusedTab && (!tabsContainer.contains || tabsContainer.contains(focusedTab)));

        // A server emoji request in flight still owns the Server tab: without
        // it the strip rendered while currentCategory was 'Server' had no tab
        // with tabindex=0, so _focusActiveTab() could not move focus in.
        const hasServer = this.serverEmojis.length > 0 || this.loadingServerEmojis;
        const categories = [];
        if (hasServer) categories.push('Server');
        categories.push(...Object.keys(this.unicodeEmojis));

        // Expose the category strip as an ARIA tab widget. The tabs are
        // icon-only, so without role=tab / aria-selected / an accessible name
        // a screen reader cannot tell which category a tab represents.
        tabsContainer.setAttribute('role', 'tablist');

        // The tab list is a pure function of (hasServer, activeCategory): the
        // category keys are static and _getCategoryIcon() is a constant switch.
        // Memoize it so repeated renders don't rebuild the same short list.
        const key = `tabs:${hasServer ? 1 : 0}:${this.currentCategory}`;
        tabsContainer.innerHTML = memoPickerHtml(key, () =>
            categories.map(cat => {
                const active = this.currentCategory === cat;
                return `<div class="emoji-tab${active ? ' active' : ''}" role="tab" tabindex="${active ? '0' : '-1'}" aria-selected="${active ? 'true' : 'false'}" aria-label="${escapeAttribute(cat)}" data-category="${escapeAttribute(cat)}">${this._getCategoryIcon(cat)}</div>`;
            }).join('')
        );
        if (hadTabFocus) this._focusActiveTab();
    },

    _getCategoryIcon(cat) {
        switch (cat) {
            case 'Server': return '<i class="ph ph-house"></i>';
            case 'Smileys': return '<i class="ph ph-smiley"></i>';
            case 'Gestures': return '<i class="ph ph-thumbs-up"></i>';
            case 'People': return '<i class="ph ph-user"></i>';
            case 'Nature': return '<i class="ph ph-tree"></i>';
            case 'Food': return '<i class="ph ph-hamburger"></i>';
            case 'Activities': return '<i class="ph ph-soccer-ball"></i>';
            case 'Travel': return '<i class="ph ph-car"></i>';
            case 'Objects': return '<i class="ph ph-lightbulb"></i>';
            case 'Symbols': return '<i class="ph ph-heart"></i>';
            default: return '<i class="ph ph-question"></i>';
        }
    },

    _renderPicker() {
        const grid = document.getElementById('emoji-grid');
        if (!grid) return;

        // Replacing the grid's innerHTML destroys the focused item node. When
        // a re-render lands while an emoji item has focus - an async server
        // emoji load settling, or a gateway update - focus fell back to
        // <body>, ejecting the keyboard user mid-navigation. Remember the
        // focused item's index and restore the roving tab stop there (the
        // grid counterpart of the tab-strip guard in _renderTabs()).
        const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
        const focusedItem = activeElement && typeof activeElement.closest === 'function' ? activeElement.closest('.emoji-item') : null;
        const hadItemFocus = !!(focusedItem && (!grid.contains || grid.contains(focusedItem)));
        const focusedIndex = hadItemFocus ? Array.from(grid.querySelectorAll('.emoji-item')).indexOf(focusedItem) : -1;

        let html = '';

        if (this.currentCategory === 'Server') {
            html += '<div class="emoji-category"><div class="emoji-category-title">Server Emojis</div><div class="emoji-category-grid">';
            if (this.loadingServerEmojis) {
                html += renderMenuLoading('Loading server emoji...');
            } else if (this.serverEmojis.length === 0) {
                html += '<div class="emoji-empty">No server emojis available</div>';
            } else {
                html += capPickerItems(this.serverEmojis).map((e, idx) =>
                    `<div class="emoji-item custom-emoji" role="button" tabindex="${idx === 0 ? '0' : '-1'}" data-emoji="${escapeAttribute(`<:${e.name}:${e.id}>`)}" data-custom="true" title=":${escapeAttribute(e.name)}:">
                        <img src="${sanitizeUrl(getAuthenticatedMediaUrl(e.url))}" alt=":${escapeAttribute(e.name)}:" loading="lazy">
                    </div>`
                ).join('');
            }
            html += '</div></div>';
        } else {
            const category = this.currentCategory;
            const emojis = this.unicodeEmojis[category] || [];
            // Static unicode category data: the grid HTML is a pure function of
            // the category name. Escape and build the whole list once, then
            // serve the validated HTML from the bounded memo on later renders
            // instead of re-escaping every emoji each time the picker opens.
            const gridHtml = memoPickerHtml(`unicode:${category}`, () => {
                let inner = `<div class="emoji-category"><div class="emoji-category-title">${category}</div><div class="emoji-category-grid">`;
                inner += emojis.map((e, idx) =>
                    `<div class="emoji-item" role="button" tabindex="${idx === 0 ? '0' : '-1'}" data-emoji="${escapeAttribute(e)}">${escapeHtml(e)}</div>`
                ).join('');
                inner += '</div></div>';
                return inner;
            });
            html += gridHtml;
        }

        grid.innerHTML = html;

        if (hadItemFocus && focusedIndex >= 0) {
            const items = Array.from(grid.querySelectorAll('.emoji-item'));
            if (items.length === 0) {
                // The rebuilt category is empty: keep the keyboard user in the
                // picker on the active tab instead of dropping them on <body>.
                this._focusActiveTab();
            } else {
                const index = Math.min(focusedIndex, items.length - 1);
                items.forEach((item, i) => item.setAttribute('tabindex', i === index ? '0' : '-1'));
                items[index].focus();
            }
        }
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            // Stop propagation to prevent document-level hide handler from firing
            e.stopPropagation();

            // Handle tab clicks
            const tab = e.target.closest('.emoji-tab');
            if (tab) {
                this.currentCategory = tab.dataset.category;
                this._renderTabs();
                this._renderPicker();
                return;
            }

            // Handle emoji clicks
            const item = e.target.closest('.emoji-item');
            if (item && this.callback) {
                this.callback(item.dataset.emoji);
                this.hide();
            }
        });

        // show() moves focus into the picker, so keys land here. The category
        // tabs and the emoji grid each get one roving tab stop; arrows /
        // Home / End move within the focused widget and Enter / Space select.
        this.element.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                this.hide();
                return;
            }
            const target = e.target;
            const onTab = !!(target && target.closest && target.closest('.emoji-tab'));
            if (!onTab && target && target.closest && !target.closest('.emoji-item')) return;

            // Category tabs used to be click-only <div>s: no tabindex and no
            // key handler, so keyboard/screen-reader users could not switch
            // categories. They share the grid's roving-tabindex helper.
            if (onTab) {
                const tabs = Array.from(this.element.querySelectorAll('.emoji-tab'));
                const result = handlePickerGridKeydown(tabs, e.key);
                if (!result.handled) return;
                e.preventDefault();
                const index = result.activateIndex >= 0 ? result.activateIndex : result.activeIndex;
                const category = tabs[index]?.dataset?.category;
                if (category) {
                    this.currentCategory = category;
                    this._renderTabs();
                    this._renderPicker();
                    // The rebuild replaces the focused tab; keep focus inside
                    // the picker so Tab still reaches the grid afterwards.
                    this._focusActiveTab();
                }
                return;
            }

            const items = Array.from(this.element.querySelectorAll('.emoji-item'));
            const result = handlePickerGridKeydown(items, e.key);
            if (!result.handled) return;
            e.preventDefault();
            if (result.activateIndex >= 0 && this.callback) {
                const item = items[result.activateIndex];
                this.callback(item.dataset.emoji);
                this.hide();
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.emoji-btn') && !e.target.closest('#status-emoji-btn')) {
                    this.hide();
                }
            }
        }, true); // Use capture phase to catch clicks before they trigger other things

        // The picker is a non-modal popover: Tab can move focus out of it into
        // the rest of the page, and then the panel's own keydown handler above
        // never sees Escape. Keep a document-level fallback alive so the open
        // picker stays dismissible, but gate it on the picker being open and
        // yield to a modal dialog stacked above it (ui/modal.js owns Escape
        // there). Storing the bound listener keeps repeated setup calls from
        // stacking duplicates.
        this._onDocumentKeydown = this._onDocumentKeydown || ((e) => this._handleDocumentKeydown(e));
        document.addEventListener('keydown', this._onDocumentKeydown);
    },

    /**
     * Escape fallback for when focus has left the panel.
     *
     * The panel keydown handler owns Escape while focus is inside it. This
     * document-level twin covers the non-modal case: after Tab moves focus
     * into the page, Escape must still close the picker and hand focus back
     * to its trigger. It never acts while the picker is closed, so unrelated
     * Escape contexts are untouched.
     */
    _handleDocumentKeydown(e) {
        if (!e || e.key !== 'Escape') return;
        if (!this.element || this.element.classList.contains('hidden')) return;
        // Focus is still inside the panel: its own handler already ran.
        if (typeof this.element.contains === 'function' && e.target && this.element.contains(e.target)) return;
        // A modal dialog on top owns Escape; do not close the picker under it.
        if (typeof document.querySelector === 'function'
            && document.querySelector('.modal:not(.hidden), .pcx-dialog')) return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        // Focus is outside the panel by definition here (Tab moved it), so
        // force the return: Escape always hands focus back to the trigger.
        this.hide({ forceRestoreFocus: true });
    },

    async loadServerEmojis(serverId) {
        // Every call supersedes the previous one, including the reset below.
        // The picker is a single shared instance and the fetch is async, so
        // without this token a slow response for a server the user already
        // left (or a second open before the first response landed) could
        // repaint its list over the newer one -- or resurrect a cleared list.
        const requestId = ++this._serverEmojisRequest;

        if (!serverId) {
            this.serverEmojis = [];
            this.loadingServerEmojis = false;
            this._reconcileCategory();
            this._renderTabs();
            this._renderPicker();
            return;
        }

        if (this.currentServerId === serverId && this.serverEmojis.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerEmojis = true;
        this.currentCategory = 'Server';
        this._renderTabs();
        this._renderPicker();

        if (typeof PlexiAPI === 'undefined') {
            this.serverEmojis = [];
            this.loadingServerEmojis = false;
            this._reconcileCategory();
            this._renderTabs();
            this._renderPicker();
            return;
        }

        try {
            const result = await PlexiAPI.getServerEmojis(serverId);
            // A newer load (another server, a re-open or a reset) owns the
            // picker now: this response must not paint, fail, or clear its
            // loading indicator.
            if (requestId !== this._serverEmojisRequest) return;
            if (result && !result.error && Array.isArray(result)) {
                this.serverEmojis = capPickerItems(result.filter(e => e.available && e.url));
                if (this.serverEmojis.length > 0 && this.currentCategory === 'Smileys') {
                    this.currentCategory = 'Server';
                }
            } else {
                this.serverEmojis = [];
            }
        } catch (err) {
            if (requestId !== this._serverEmojisRequest) return;
            console.warn('Failed to load server emojis:', err);
            this.serverEmojis = [];
        }

        this.loadingServerEmojis = false;
        this._reconcileCategory();
        this._renderTabs();
        this._renderPicker();
    },

    updateServerEmojis(serverId, emojis = []) {
        const normalized = capPickerItems(
            Array.isArray(emojis) ? emojis.filter(e => e?.available && e?.url) : []
        );

        if (serverId && typeof PlexiAPI !== 'undefined') {
            PlexiAPI.warmCache?.(`/servers/${serverId}/emojis`, normalized);
        }

        if (String(this.currentServerId) !== String(serverId)) {
            return;
        }

        this.serverEmojis = normalized;
        if (this.currentCategory === 'Server' && normalized.length === 0) {
            this.currentCategory = 'Smileys';
        } else if (normalized.length > 0 && this.currentCategory === 'Smileys') {
            this.currentCategory = 'Server';
        }

        this._renderTabs();
        this._renderPicker();
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;
        // Remember the opener for Escape / post-selection focus restoration.
        // Ignore a focus already inside the picker (a re-open while visible).
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        this._returnFocus = active && (!this.element.contains || !this.element.contains(active)) ? active : null;
        setPickerTriggerExpanded(this._returnFocus, true, this.element?.id);
        // Arm the Back guard on reveal: Back closes the picker (restoring
        // focus to the opener, like Escape) instead of replaying the
        // channel entry underneath it.
        registerHistoryDismiss('emoji-picker', () => this.hide());

        // Load server emojis if server changed
        if (serverId) {
            this.loadServerEmojis(serverId);
        } else {
            this.serverEmojis = [];
            if (this.currentCategory === 'Server') this.currentCategory = 'Smileys';
            this._renderTabs();
            this._renderPicker();
        }

        // Use requestAnimationFrame to ensure rendering is complete before measuring
        if (this._showFrame !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._showFrame);
        }
        this._showFrame = requestAnimationFrame(() => {
            this._showFrame = null;
            const pickerWidth = 320;
            const pickerHeight = 350;
            positionPicker(this.element, x, y, pickerWidth, pickerHeight);
            this.element.classList.remove('hidden');
            // The picker sits at the end of <body>, far from its trigger in DOM
            // order: tabbing from the trigger used to skip the whole widget.
            // Land on the active tab so keyboard users are inside it.
            this._focusActiveTab();
        });
    },

    /** Keep keyboard focus in the picker after an innerHTML rebuild. */
    _focusActiveTab() {
        const tab = this.element?.querySelector?.('.emoji-tab[tabindex="0"]');
        if (tab && typeof tab.focus === 'function') tab.focus();
    },

    /**
     * Return focus to the control that opened the picker. Without this, a
     * keyboard user who dismisses with Escape or after picking an emoji is
     * dropped at the document body and has to tab all the way back.
     *
     * Restore only while the picker still owns focus (or `force` is set): an
     * outside click focuses the pressed control on mousedown before this
     * close path runs, and a selection callback may deliberately move focus
     * (the composer emoji callback focuses the message input). Unconditionally
     * refocusing the trigger yanked focus back from both -- the same rule
     * ContextMenu.hide() follows. Escape passes force because it must always
     * hand focus back, even after Tab left the panel.
     */
    _restoreFocus(force = false) {
        const opener = this._returnFocus;
        this._returnFocus = null;
        setPickerTriggerExpanded(opener, false, this.element?.id);
        if (!opener || opener.isConnected === false || typeof opener.focus !== 'function') return;
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        const pickerOwnsFocus = force
            || !active
            || active === opener
            || active === document.body
            || active === document.documentElement
            || (this.element && typeof this.element.contains === 'function' && this.element.contains(active));
        if (pickerOwnsFocus) opener.focus();
    },

    hide({ forceRestoreFocus = false } = {}) {
        // Cancel a show() frame that has not fired yet: without this the
        // frame removes 'hidden' (and steals focus) after hide(), e.g.
        // when the open channel is deleted right after the picker opens.
        if (this._showFrame !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._showFrame);
        }
        this._showFrame = null;
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
        // Drop the Back guard on every UI close so its marker entry is
        // popped without replaying navigation; on a Back dismissal the
        // guard has already cleared the registry, so this is a no-op.
        unregisterHistoryDismiss('emoji-picker');
        this._restoreFocus(forceRestoreFocus);
    },

    clearCache(serverId = null) {
        if (serverId && String(this.currentServerId) !== String(serverId)) {
            return;
        }
        this.serverEmojis = [];
        this.currentServerId = null;
        if (this.currentCategory === 'Server') {
            this.currentCategory = 'Smileys';
        }
    }
};

/**
 * Build the id -> sticker index used by the picker's click handler.
 *
 * The handler used to walk every pack and every sticker (`String(s.id) ===
 * String(clickedId)`) for each click: O(total stickers) per selection, with a
 * fresh `String()` conversion for every sticker it passed. Packs/stickers are
 * server-controlled and a server can carry thousands of them, so that lookup
 * grew with a value the client does not control.
 *
 * The index is built from the current pack list only (see `_render()` /
 * `_stickerById()`); it is never retained across a data swap, so it cannot go
 * stale or leak a sticker belonging to another server/user. First duplicate id
 * wins, matching the old `.find()` order. Lookup keys are `String(id)`, exactly
 * as before, and no escaping/URL-gating is touched here.
 */
export function buildStickerIndex(packs) {
    const index = new Map();
    if (!Array.isArray(packs)) return index;
    for (const pack of packs) {
        const stickers = Array.isArray(pack?.stickers) ? pack.stickers : [];
        for (const sticker of stickers) {
            if (sticker == null) continue;
            const key = String(sticker.id);
            if (!index.has(key)) index.set(key, sticker);
        }
    }
    return index;
}

export const StickerPicker = {
    element: null,
    callback: null,
    serverPacks: [],
    currentServerId: null,
    currentPackId: null,
    loadingServerStickers: false,
    /** Monotonic id of the latest loadServerStickers() call; older responses are dropped. */
    _serverStickersRequest: 0,
    /** Pending show() frame; hide() cancels it (see EmojiPicker._showFrame). */
    _showFrame: null,
    /** Per-data-set id index; rebuilt on every render, never shared across swaps. */
    _stickerIndex: null,
    _stickerIndexSource: null,
    /** Document-level Escape fallback, kept across repeated listener setup. */
    _onDocumentKeydown: null,

    init() {
        this.element = document.getElementById('sticker-picker');
        if (!this.element) {
             const container = document.createElement('div');
             container.id = 'sticker-picker';
             container.className = 'emoji-picker hidden';
             document.body.appendChild(container);
             this.element = container;
        }

        // Same dialog semantics as the emoji panel (see EmojiPicker.init()).
        this.element.setAttribute('role', 'dialog');
        this.element.setAttribute('aria-label', 'Sticker picker');

        this.element.innerHTML = `
            <div class="emoji-picker-header">
                <div class="emoji-picker-tabs" id="sticker-pack-tabs"></div>
            </div>
            <div id="sticker-grid" class="emoji-grid"></div>
        `;

        this._setupEventListeners();
    },

    async loadServerStickers(serverId) {
        // Same supersession rule as loadServerEmojis(): only the response for
        // the latest request may paint, so a slow pack list for a server the
        // user already left cannot overwrite the newer one or a reset.
        const requestId = ++this._serverStickersRequest;

        if (!serverId) {
            this.serverPacks = [];
            this.loadingServerStickers = false;
            this._render();
            return;
        }

        if (this.currentServerId === serverId && this.serverPacks.length > 0) {
            return;
        }

        this.currentServerId = serverId;
        this.loadingServerStickers = true;
        this._render();

        if (typeof PlexiAPI === 'undefined') {
            this.serverPacks = [];
            this.loadingServerStickers = false;
            this._render();
            return;
        }

        try {
            const result = await PlexiAPI.getServerStickers(serverId);
            // See loadServerEmojis(): a superseded response must be inert.
            if (requestId !== this._serverStickersRequest) return;
            if (result && !result.error && Array.isArray(result)) {
                this.serverPacks = capPickerItems(result);
                if (this.serverPacks.length > 0) {
                    this.currentPackId = this.serverPacks[0].id;
                }
            } else {
                this.serverPacks = [];
            }
        } catch (err) {
            if (requestId !== this._serverStickersRequest) return;
            console.warn('Failed to load server stickers:', err);
            this.serverPacks = [];
        }

        this.loadingServerStickers = false;
        this._render();
    },

    _render() {
        // Rebuild the index from the current packs on each render. `_render()`
        // is the single funnel through which every `serverPacks` assignment
        // passes, so the index always describes exactly the data on screen.
        this._stickerIndexSource = this.serverPacks;
        this._stickerIndex = buildStickerIndex(this.serverPacks);
        this._renderTabs();
        this._renderPicker();
    },

    /** O(1) sticker lookup, guarded against a pack swap without a render. */
    _stickerById(stickerId) {
        if (this._stickerIndexSource !== this.serverPacks) {
            // Defensive: if `serverPacks` was replaced behind our back (e.g. a
            // cross-user switch that skipped `_render()`), rebuild rather than
            // return a stale/other-user sticker from the previous index.
            this._stickerIndexSource = this.serverPacks;
            this._stickerIndex = buildStickerIndex(this.serverPacks);
        }
        return this._stickerIndex?.get(String(stickerId)) ?? null;
    },

    _renderTabs() {
        const tabsContainer = document.getElementById('sticker-pack-tabs');
        if (!tabsContainer) return;

        // Match the emoji picker: expose the pack strip as an ARIA tab widget
        // and name each icon-only tab from its pack name.
        tabsContainer.setAttribute('role', 'tablist');

        if (this.loadingServerStickers) {
            tabsContainer.innerHTML = '<div class="emoji-tab active">...</div>';
            return;
        }

        if (this.serverPacks.length === 0) {
            tabsContainer.innerHTML = '<div class="emoji-tab active"><i class="ph ph-prohibit"></i></div>';
            return;
        }

        const html = capPickerItems(this.serverPacks).map(pack => {
            const active = this.currentPackId === pack.id;
            return `<div class="emoji-tab${active ? ' active' : ''}" role="tab" tabindex="${active ? '0' : '-1'}" aria-selected="${active ? 'true' : 'false'}" aria-label="${escapeAttribute(pack.name)}" data-pack-id="${escapeAttribute(pack.id)}" title="${escapeAttribute(pack.name)}"><i class="ph ph-package"></i></div>`;
        }).join('');

        tabsContainer.innerHTML = html;
    },

    _renderPicker() {
        const grid = document.getElementById('sticker-grid');
        if (!grid) return;

        if (this.loadingServerStickers) {
            grid.innerHTML = renderMenuLoading('Loading stickers...');
            return;
        }

        if (this.serverPacks.length === 0) {
            grid.innerHTML = '<div class="emoji-empty">No stickers available</div>';
            return;
        }

        const currentPack = this.serverPacks.find(p => p.id === this.currentPackId) || this.serverPacks[0];
        // Each pack's `stickers` array is server-controlled too. Cap it at the
        // render choke point so one oversized pack cannot mount an unbounded
        // row list, and so a non-array value cannot throw here.
        const stickers = capPickerItems(currentPack.stickers);

        let html = `<div class="emoji-category"><div class="emoji-category-title">${escapeHtml(currentPack.name)}</div><div class="emoji-category-grid sticker-grid-layout">`;

        if (stickers.length === 0) {
             html += '<div class="emoji-empty">Pack is empty</div>';
        } else {
            html += stickers.map((s, idx) =>
                `<div class="sticker-item" role="button" tabindex="${idx === 0 ? '0' : '-1'}" data-sticker-id="${escapeAttribute(s.id)}" title="${escapeAttribute(s.name)}" style="width: 80px; height: 80px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 5px;">
                    <img src="${sanitizeUrl(getAuthenticatedMediaUrl(s.url))}" alt="${escapeAttribute(s.name)}" loading="lazy" style="max-width: 100%; max-height: 100%; object-fit: contain;">
                </div>`
            ).join('');
        }

        html += '</div></div>';
        grid.innerHTML = html;
    },

    _setupEventListeners() {
        this.element.addEventListener('click', (e) => {
            e.stopPropagation();

            const tab = e.target.closest('.emoji-tab');
            if (tab && tab.dataset.packId) {
                this.currentPackId = tab.dataset.packId;
                this._render();
                return;
            }

            const item = e.target.closest('.sticker-item');
            if (item && this.callback) {
                const stickerId = item.dataset.stickerId;
                // Contract: consumers receive the full sticker object
                // (id/name/url), not the raw id string. Resolve it through the
                // per-data-set index instead of rescanning every pack/sticker.
                const sticker = this._stickerById(stickerId);
                if (sticker) {
                    this.callback(sticker);
                    this.hide();
                }
            }
        });

        // Match the emoji picker: focus starts on the pack tabs, arrows /
        // Home / End move within the focused widget, and Tab reaches the
        // sticker grid's single tab stop. Selection resolves through
        // _stickerById so the same per-data-set isolation as the click path
        // is preserved.
        this.element.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                this.hide();
                return;
            }
            const target = e.target;
            const onTab = !!(target && target.closest && target.closest('.emoji-tab'));
            if (!onTab && target && target.closest && !target.closest('.sticker-item')) return;

            if (onTab) {
                const tabs = Array.from(this.element.querySelectorAll('.emoji-tab'));
                const result = handlePickerGridKeydown(tabs, e.key);
                if (!result.handled) return;
                e.preventDefault();
                const index = result.activateIndex >= 0 ? result.activateIndex : result.activeIndex;
                const packId = tabs[index]?.dataset?.packId;
                if (packId != null) {
                    this.currentPackId = packId;
                    this._render();
                    this._focusActiveTab();
                }
                return;
            }

            const items = Array.from(this.element.querySelectorAll('.sticker-item'));
            const result = handlePickerGridKeydown(items, e.key);
            if (!result.handled) return;
            e.preventDefault();
            if (result.activateIndex >= 0 && this.callback) {
                const item = items[result.activateIndex];
                const sticker = this._stickerById(item.dataset.stickerId);
                if (sticker) {
                    this.callback(sticker);
                    this.hide();
                }
            }
        });

        document.addEventListener('click', (e) => {
            if (this.element && !this.element.classList.contains('hidden')) {
                if (!e.target.closest('.emoji-picker') && !e.target.closest('.sticker-btn')) {
                    this.hide();
                }
            }
        }, true);

        // Same non-modal popover contract as the emoji picker above: Tab can
        // move focus out of the panel, where this.element's keydown handler
        // never sees Escape. Keep a document-level fallback alive so the open
        // picker stays dismissible, but gate it on the picker being open and
        // yield to a modal dialog stacked above it (ui/modal.js owns Escape
        // there). Storing the bound listener keeps repeated setup calls from
        // stacking duplicates.
        this._onDocumentKeydown = this._onDocumentKeydown || ((e) => this._handleDocumentKeydown(e));
        document.addEventListener('keydown', this._onDocumentKeydown);
    },

    show(x, y, callback, serverId = null) {
        if (!this.element) {
            this.init();
        }
        if (!this.element) return;

        this.callback = callback;
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        this._returnFocus = active && (!this.element.contains || !this.element.contains(active)) ? active : null;
        setPickerTriggerExpanded(this._returnFocus, true, this.element?.id);
        // Arm the Back guard on reveal (see EmojiPicker.show).
        registerHistoryDismiss('sticker-picker', () => this.hide());

        if (serverId) {
            this.loadServerStickers(serverId);
        } else {
            this.serverPacks = [];
            this._render();
        }

        if (this._showFrame !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._showFrame);
        }
        this._showFrame = requestAnimationFrame(() => {
            this._showFrame = null;
            const pickerWidth = 320;
            const pickerHeight = 350;
            positionPicker(this.element, x, y, pickerWidth, pickerHeight);
            this.element.classList.remove('hidden');
            this._focusActiveTab();
        });
    },

    /** Keep keyboard focus in the picker after an innerHTML rebuild. */
    _focusActiveTab() {
        const tab = this.element?.querySelector?.('.emoji-tab[tabindex="0"]');
        if (tab && typeof tab.focus === 'function') tab.focus();
    },

    /**
     * Escape fallback for when focus has left the panel.
     *
     * Mirrors EmojiPicker._handleDocumentKeydown(): the panel keydown handler
     * owns Escape while focus is inside it, this document-level twin covers
     * the non-modal case after Tab moves focus into the page. It never acts
     * while the picker is closed, and yields to a modal dialog on top so
     * unrelated Escape contexts are untouched.
     */
    _handleDocumentKeydown(e) {
        if (!e || e.key !== 'Escape') return;
        if (!this.element || this.element.classList.contains('hidden')) return;
        // Focus is still inside the panel: its own handler already ran.
        if (typeof this.element.contains === 'function' && e.target && this.element.contains(e.target)) return;
        // A modal dialog on top owns Escape; do not close the picker under it.
        if (typeof document.querySelector === 'function'
            && document.querySelector('.modal:not(.hidden), .pcx-dialog')) return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        // Same forced return as EmojiPicker._handleDocumentKeydown(): focus is
        // outside the panel here, and Escape must still hand it to the trigger.
        this.hide({ forceRestoreFocus: true });
    },

    /** Same focus-ownership rule as EmojiPicker._restoreFocus(). */
    _restoreFocus(force = false) {
        const opener = this._returnFocus;
        this._returnFocus = null;
        setPickerTriggerExpanded(opener, false, this.element?.id);
        if (!opener || opener.isConnected === false || typeof opener.focus !== 'function') return;
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        const pickerOwnsFocus = force
            || !active
            || active === opener
            || active === document.body
            || active === document.documentElement
            || (this.element && typeof this.element.contains === 'function' && this.element.contains(active));
        if (pickerOwnsFocus) opener.focus();
    },

    hide({ forceRestoreFocus = false } = {}) {
        // Cancel a show() frame that has not fired yet: without this the
        // frame removes 'hidden' (and steals focus) after hide(), e.g.
        // when the open channel is deleted right after the picker opens.
        if (this._showFrame !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._showFrame);
        }
        this._showFrame = null;
        if (this.element) this.element.classList.add('hidden');
        this.callback = null;
        // Drop the Back guard on every UI close (see EmojiPicker.hide).
        unregisterHistoryDismiss('sticker-picker');
        this._restoreFocus(forceRestoreFocus);
    }
};
