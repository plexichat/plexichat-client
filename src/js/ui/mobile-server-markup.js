// Server-controlled names are interpolated into both text and quoted
// attributes below. Use the statically imported escapers from ui/sanitize.js
// rather than the plain writable `window.escapeHtml` / `window.escapeAttribute`
// bridges installed by the UI barrel: any page script or DOM-clobbering gadget
// can replace those globals with identity functions, which turns
// `title="${server.name}"` into an attribute-breakout / stored-XSS sink.
import { escapeHtml, escapeAttribute } from './sanitize.js';

/**
 * Build the mobile server-grid markup.
 *
 * `getComputedStyle(document.documentElement).getPropertyValue('--accent')`
 * forces a synchronous style resolution. renderMobileServersGrid() used to run
 * it once *per server row*, so opening the sheet with N servers performed N
 * identical reads of the same document-wide token on every render (sheet open,
 * server refresh, layout switch). The token is constant for a render, so the
 * caller resolves it once and passes it in. `resolveAccent` is injected so a
 * scalar test can count how many times the expensive read happens for any
 * number of rows; the production caller re-resolves on every render, so a
 * runtime accent/theme change is never served from a stale cache.
 *
 * @param {Array<object>} servers
 * @param {() => string} resolveAccent - returns the resolved --accent token
 * @returns {string} joined row markup
 */
export function buildMobileServerGridMarkup(servers, resolveAccent) {
    const accent = resolveAccent();
    const avatarColor = globalThis.getAvatarColor;
    return (Array.isArray(servers) ? servers : []).map((server) => {
        const rawName = server.name || '';
        const safeServerName = escapeHtml(rawName);
        const safeServerNameAttr = escapeAttribute(rawName);
        const safeServerId = escapeAttribute(String(server.id ?? ''));
        const initialRaw = server.name ? server.name.charAt(0).toUpperCase() : '?';
        const safeInitial = escapeHtml(initialRaw);
        const bgColor = typeof avatarColor === 'function' ? avatarColor(server.id) : accent;

        return `
                <button class="mobile-server-item" data-server-id="${safeServerId}" title="${safeServerNameAttr}">
                    <div class="mobile-server-icon" data-server-id="${safeServerId}" style="background: ${bgColor};">
                        <span class="server-initial">${safeInitial}</span>
                    </div>
                    <span class="mobile-server-name">${safeServerName}</span>
                </button>
            `;
    }).join('');
}
