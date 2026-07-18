/**
 * Plexichat UI Utilities - Sanitization / escaping helpers
 */

export function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

export function escapeAttribute(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function escapeCssSelector(value) {
    const rawValue = String(value ?? '');
    if (window.CSS?.escape) {
        return window.CSS.escape(rawValue);
    }
    return rawValue.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
}

export function sanitizeUrl(value, allowedSchemes = ['http:', 'https:', 'blob:', 'data:']) {
    if (!value) return '';

    try {
        const url = new URL(String(value), window.location.origin);
        return allowedSchemes.includes(url.protocol) ? url.toString() : '';
    } catch {
        return '';
    }
}

export function sanitizeCssColor(value, fallback = '#6b7280') {
    const color = String(value ?? '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    if (/^rgba?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^hsla?\(([0-9., %]+)\)$/.test(color)) return color;
    if (/^[a-zA-Z-]+$/.test(color)) return color;
    return fallback;
}
