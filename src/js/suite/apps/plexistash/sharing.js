/**
 * PlexiStash sharing panel: link generation, a permission matrix and
 * expiry/settings controls.
 *
 * Link creation goes through the injected, permission-checked grant API; the
 * client never fabricates an access token. The generated URL only contains
 * allowlisted query parameters and is built from a safe origin.
 */

import { copyToClipboard } from '../../../ui/clipboard.js';

/**
 * i18n-aware user-facing copy strings. A translation catalog may be installed
 * at runtime; without one the English fallback keeps the original wording.
 */
function shareText(key, fallback) {
    const translate = globalThis.window?.i18n?.t;
    if (typeof translate === 'function') {
        const value = translate(`plexistash.share.${key}`);
        if (typeof value === 'string' && value) return value;
    }
    return fallback;
}

/** Capability rows and the subject tiers that can hold them. */
export const PERMISSION_MATRIX = Object.freeze([
    { permission: 'view_metadata', label: 'View metadata', viewer: true, editor: true, owner: true },
    { permission: 'preview', label: 'Preview', viewer: true, editor: true, owner: true },
    { permission: 'download', label: 'Download', viewer: false, editor: true, owner: true },
    { permission: 'edit', label: 'Edit', viewer: false, editor: true, owner: true },
    { permission: 'share', label: 'Share', viewer: false, editor: false, owner: true },
    { permission: 'delete', label: 'Delete', viewer: false, editor: false, owner: true },
    { permission: 'manage_versions', label: 'Manage versions', viewer: false, editor: true, owner: true },
]);

export const SHARE_TIERS = Object.freeze(['viewer', 'editor', 'owner']);

/** Presets offered in the expiry control (seconds). */
export const EXPIRY_PRESETS = Object.freeze([
    { value: 3600, label: '1 hour' },
    { value: 86400, label: '1 day' },
    { value: 604800, label: '7 days' },
    { value: 2592000, label: '30 days' },
]);

/** Safe origin for a generated link, falling back to the current origin. */
export function shareOrigin(base = '') {
    try {
        const current = String(globalThis.window?.location?.origin || '');
        const fallback = /^https?:\/\//.test(current) ? current : 'https://localhost';
        const parsed = new URL(String(base || ''), fallback);
        if (!/^https?:$/.test(parsed.protocol)) return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

/**
 * Build a share URL with only allowlisted parameters.
 * @param {{origin?: string, itemId?: string|number, token?: string, password?: boolean, expiresAt?: number}} options
 * @returns {string|null} null when a token or valid item id is missing
 */
export function buildShareUrl({
    origin = '',
    itemId,
    token,
    password = false,
    expiresAt = null,
} = {}) {
    const base = shareOrigin(origin);
    if (!base || itemId === undefined || itemId === null || itemId === '') return null;
    if (!token || typeof token !== 'string') return null;
    const safeId = encodeURIComponent(String(itemId));
    const url = new URL(`${base}/suite/stash/shared/${safeId}`);
    url.searchParams.set('token', token);
    if (password) url.searchParams.set('pw', '1');
    if (Number(expiresAt) > 0) url.searchParams.set('exp', String(Math.floor(Number(expiresAt))));
    return url.href;
}

/**
 * Create a share link by asking the injected grant API for a link subject.
 * @param {{itemId?: string|number, permissions?: string[], expiresIn?: number,
 *   passwordRequired?: boolean, grant?: Function, now?: Function}} options
 * @returns {Promise<{url: string|null, token: string|null, error: string|null}>}
 */
export async function createShareLink({
    itemId,
    permissions = ['preview'],
    expiresIn = 86400,
    passwordRequired = false,
    grant,
    now = Date.now,
} = {}) {
    if (itemId === undefined || itemId === null || itemId === '') {
        return { url: null, token: null, error: 'Missing item' };
    }
    const perms = Array.isArray(permissions) ? permissions.filter((p) => typeof p === 'string') : [];
    if (!perms.length) return { url: null, token: null, error: 'Select at least one permission' };
    const seconds = Math.min(2592000, Math.max(60, Number(expiresIn) || 86400));
    const expiresAt = now() + seconds * 1000;
    let result;
    try {
        result = await grant?.(itemId, {
            subject_type: 'link',
            permissions: perms,
            expires_at: expiresAt,
            password_required: Boolean(passwordRequired),
        });
    } catch (error) {
        return { url: null, token: null, error: error?.message || 'Link creation failed' };
    }
    if (result?.error) return { url: null, token: null, error: result.error.message || 'Link creation failed' };
    const token = result?.token || result?.data?.token
        || result?.grant?.token || result?.link?.token || result?.id;
    if (!token) return { url: null, token: null, error: 'Server did not return a link token' };
    const url = buildShareUrl({
        itemId,
        token: String(token),
        password: passwordRequired,
        expiresAt,
    });
    return { url, token: String(token), error: null };
}

/** Render the permission matrix as an accessible table of checkboxes. */
export function renderPermissionMatrix(selected = ['preview']) {
    const chosen = new Set(Array.isArray(selected) ? selected : []);
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-share-matrix';
    const table = document.createElement('table');
    table.setAttribute('aria-label', shareText('permissionMatrix', 'Share permissions'));
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const text of ['Permission', ...SHARE_TIERS]) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = text.charAt(0).toUpperCase() + text.slice(1);
        headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    for (const row of PERMISSION_MATRIX) {
        const tr = document.createElement('tr');
        tr.dataset.permission = row.permission;
        const label = document.createElement('th');
        label.scope = 'row';
        label.textContent = row.label;
        tr.appendChild(label);
        for (const tier of SHARE_TIERS) {
            const cell = document.createElement('td');
            if (row[tier]) {
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.className = 'plexistash-share-permission';
                box.dataset.permission = row.permission;
                box.dataset.tier = tier;
                box.checked = chosen.has(row.permission);
                box.setAttribute('aria-label', `${row.label} (${tier})`);
                cell.appendChild(box);
            } else {
                cell.textContent = '—';
                cell.classList.add('is-unavailable');
            }
            tr.appendChild(cell);
        }
        body.appendChild(tr);
    }
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
}

/** Read the checked permissions from a rendered matrix. */
export function readMatrixPermissions(matrix) {
    return [...new Set(Array.from(matrix?.querySelectorAll?.('.plexistash-share-permission:checked') || [])
        .map((box) => box.dataset.permission).filter(Boolean))];
}

/**
 * Render expiry + link settings. Returns the element and a `settings()` reader.
 */
export function renderShareSettings({ expiresIn = 86400, passwordRequired = false } = {}) {
    const root = document.createElement('div');
    root.className = 'plexistash-share-settings';

    const expiryLabel = document.createElement('label');
    expiryLabel.className = 'plexistash-share-setting';
    expiryLabel.textContent = 'Link expires after ';
    const select = document.createElement('select');
    select.className = 'form-input plexistash-share-expiry';
    select.setAttribute('aria-label', 'Link expiry');
    for (const preset of EXPIRY_PRESETS) {
        const option = document.createElement('option');
        option.value = String(preset.value);
        option.textContent = preset.label;
        if (Number(preset.value) === Number(expiresIn)) option.selected = true;
        select.appendChild(option);
    }
    select.value = String(Number(expiresIn) || 86400);
    expiryLabel.appendChild(select);
    root.appendChild(expiryLabel);

    const passwordLabel = document.createElement('label');
    passwordLabel.className = 'plexistash-share-setting plexistash-share-password';
    const password = document.createElement('input');
    password.type = 'checkbox';
    password.className = 'plexistash-share-password-toggle';
    password.checked = Boolean(passwordRequired);
    passwordLabel.append(password, document.createTextNode(' Require a password'));
    root.appendChild(passwordLabel);

    return {
        element: root,
        settings() {
            return {
                expiresIn: Number(select.value) || 86400,
                passwordRequired: password.checked,
            };
        },
    };
}

/** Render a generated link with a copy affordance that degrades safely. */
export function renderShareLink(url, { onCopy } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-share-link';
    if (!url) {
        wrap.textContent = 'No link was generated.';
        return wrap;
    }
    const input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.className = 'form-input plexistash-share-link-input';
    input.value = url;
    input.setAttribute('aria-label', 'Generated share link');
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-secondary btn-sm plexistash-share-copy';
    const idleLabel = shareText('copy', 'Copy link');
    copy.textContent = idleLabel;
    // The "Copy link" -> "Copied!" flip is the inline confirmation, but it is
    // transient (reset below on a short timer). A screen-reader user still
    // reading the share panel would miss it. Keep the visual flip and route
    // the message through this persistent polite/atomic region, matching the
    // PlexiSum and invite-copy affordances. aria-live preserves the native
    // button role; aria-atomic announces the whole new label.
    copy.setAttribute('aria-live', 'polite');
    copy.setAttribute('aria-atomic', 'true');
    // Feedback state is scoped to this rendered link, not to the module, so a
    // re-render (including an in-tab account switch) can never inherit a
    // pending reset timer from another link or account.
    let resetTimer = null;
    copy.addEventListener('click', () => {
        onCopy?.(url);
        // Route through the shared helper: it awaits the write and reports the
        // real outcome instead of claiming success for a rejected copy.
        void copyToClipboard(
            url,
            shareText('copied', 'Link copied to clipboard'),
            shareText('copyFailed', 'Could not copy link - select it manually'),
        ).then((copied) => {
            if (!copied) return;
            copy.textContent = shareText('copiedLabel', 'Copied!');
            if (resetTimer) clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
                copy.textContent = idleLabel;
                resetTimer = null;
            }, 1200);
        });
    });
    wrap.append(input, copy);
    return wrap;
}
