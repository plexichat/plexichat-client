/**
 * PlexiStash inline previews — Drive-style "click a file, see it" rendering.
 *
 * Builds a preview element for common content types using the item's
 * permission-checked media URL (resolved through the short-lived one-time
 * download-ticket flow; this module never guesses authorization from the
 * item card). Supported kinds:
 * - images            → <img>
 * - video / audio     → native players with controls
 * - PDF               → <embed>, falling back to an icon tile on failure
 * - text/markdown/code→ first ~50 lines in a <pre>
 *
 * Anything else (or any resolution failure) returns null and the caller keeps
 * the preview hidden.
 */

import { safeMediaUrl } from './media-url.js';

/** How many lines of a text file to render inline. */
const TEXT_PREVIEW_MAX_LINES = 50;

/** Content types treated as inline-renderable text. */
const TEXT_LIKE_APPLICATION_TYPES = new Set([
    'application/json',
    'application/xml',
    'application/javascript',
    'application/x-javascript',
    'application/typescript',
    'application/x-yaml',
    'application/yaml',
    'application/sql',
    'application/x-sh',
]);

const CODE_EXTENSION_RE = /\.(txt|md|markdown|csv|tsv|json|xml|yml|yaml|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|zsh|sql|toml|ini|cfg|conf|env|gitignore|dockerfile|makefile|html?|css|scss|less|vue|svelte)$/i;

function classifyPreviewKind(item) {
    if (!item || (item.item_type !== 'file' && item.item_type !== 'shortcut')) return null;
    const metadata = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const type = String(metadata.content_type || '').toLowerCase();
    const title = String(item.title || '');
    if (type.startsWith('image/')) return 'image';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('audio/')) return 'audio';
    if (type === 'application/pdf' || type.endsWith('/pdf')) return 'pdf';
    if (type.startsWith('text/') || TEXT_LIKE_APPLICATION_TYPES.has(type)) return 'text';
    // Unknown/empty content type: fall back to the file extension.
    if (!type && CODE_EXTENSION_RE.test(title)) return 'text';
    if (CODE_EXTENSION_RE.test(title) && !type.startsWith('font/')) return 'text';
    return null;
}

/**
 * Resolve a permission-checked, short-lived media URL for an item.
 * @param {Object} item
 * @param {{createTicket: Function, redeemTicket: Function}} deps
 * @returns {Promise<string|null>}
 */
async function resolveMediaUrl(item, { createTicket, redeemTicket }) {
    if (typeof createTicket !== 'function' || typeof redeemTicket !== 'function') return null;
    const ticket = await createTicket(item.id);
    if (ticket?.error) return null;
    const ticketValue = ticket?.ticket || ticket?.data?.ticket;
    if (!ticketValue) return null;
    const redeemed = await redeemTicket(ticketValue);
    if (redeemed?.error) return null;
    // Never hand an unvalidated API URL to an image/video/audio/embed sink:
    // a javascript:/data: value would otherwise become a script vector.
    return safeMediaUrl(redeemed?.media_url || redeemed?.data?.media_url);
}

function fallbackTile(message) {
    const tile = document.createElement('div');
    tile.className = 'plexistash-preview-fallback';
    const icon = document.createElement('i');
    icon.className = 'ph ph-file';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = message || 'No inline preview available';
    tile.append(icon, label);
    return tile;
}

function buildTextNode(text, title) {
    const lines = String(text || '').split('\n');
    const shown = lines.slice(0, TEXT_PREVIEW_MAX_LINES);
    const pre = document.createElement('pre');
    pre.className = 'plexistash-preview-text';
    pre.textContent = shown.join('\n');
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-preview-body';
    wrap.appendChild(pre);
    if (lines.length > TEXT_PREVIEW_MAX_LINES) {
        const more = document.createElement('p');
        more.className = 'plexistash-preview-note';
        more.textContent = `Showing first ${TEXT_PREVIEW_MAX_LINES} of ${lines.length} lines — download to view everything.`;
        wrap.appendChild(more);
    }
    wrap.dataset.previewTitle = title || '';
    return wrap;
}

/**
 * Build the inline preview element for a Stash item.
 *
 * @param {Object} item Stash item (file or shortcut).
 * @param {{createTicket?: Function, redeemTicket?: Function}} [deps]
 *   Ticket/redeem API bindings; defaults expect them to be provided by the
 *   caller (the workspace passes the real API functions).
 * @returns {Promise<HTMLElement|null>} the preview node, or null when there is
 *   nothing safe/renderable to show.
 */
export async function renderStashItemPreview(item, deps = {}) {
    const kind = classifyPreviewKind(item);
    if (!kind) return null;

    let url;
    try {
        url = await resolveMediaUrl(item, deps);
    } catch {
        return null;
    }
    if (!url) return null;

    if (kind === 'text') {
        try {
            const response = await fetch(url, { credentials: 'include' });
            if (!response.ok) return null;
            const text = await response.text();
            return buildTextNode(text, item.title);
        } catch {
            return null;
        }
    }

    const title = String(item.title || 'Preview');

    if (kind === 'image') {
        const img = document.createElement('img');
        img.className = 'plexistash-preview-image';
        img.alt = title;
        // A broken/oversized image must not silently vanish and leave a
        // blank stage: swap in the same fallback tile the PDF branch uses
        // so the user sees why nothing rendered and that Download is the
        // way to open the file.
        img.addEventListener('error', () => {
            img.replaceWith(fallbackTile('Image preview unavailable — use Download'));
        });
        img.src = url;
        return img;
    }

    if (kind === 'video') {
        const video = document.createElement('video');
        video.className = 'plexistash-preview-media';
        video.controls = true;
        video.preload = 'metadata';
        video.setAttribute('aria-label', title);
        video.src = url;
        return video;
    }

    if (kind === 'audio') {
        const audio = document.createElement('audio');
        audio.className = 'plexistash-preview-audio';
        audio.controls = true;
        audio.preload = 'metadata';
        audio.setAttribute('aria-label', title);
        audio.src = url;
        const wrap = document.createElement('div');
        wrap.className = 'plexistash-preview-body';
        const icon = document.createElement('i');
        icon.className = 'ph ph-file-audio';
        icon.setAttribute('aria-hidden', 'true');
        wrap.append(icon, audio);
        return wrap;
    }

    // PDF: embed when possible, otherwise a graceful fallback tile.
    const embed = document.createElement('embed');
    embed.className = 'plexistash-preview-pdf';
    embed.type = 'application/pdf';
    embed.title = title;
    embed.src = url;
    const guard = setTimeout(() => embed.dispatchEvent(new Event('error')), 15000);
    embed.addEventListener('error', () => {
        clearTimeout(guard);
        embed.replaceWith(fallbackTile('PDF preview unavailable — use Download'));
    });
    return embed;
}

/** Exposed for tests / callers that only want classification. */
export { classifyPreviewKind as stashInlinePreviewKind };
