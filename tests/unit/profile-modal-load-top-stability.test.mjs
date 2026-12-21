/**
 * The profile card must not move while its async contents land.
 *
 * showUserProfile() paints a loading line first and then fills the same card
 * with the username, id, pronouns, status, badges, actions and private note.
 * The shared .modal centres its content, so every one of those fields grew
 * the card and moved its top edge - together with the banner, avatar, close
 * control and the loading line already on screen - up by half the growth.
 * The card is now anchored at the top, at the offset a full-height (90vh)
 * card would have been centred at.
 *
 * happy-dom has no layout engine, so the box estimator below sums what
 * happy-dom does resolve from the real stylesheet cascade: padding, margins,
 * explicit heights and line boxes. It is a differential measurement (the same
 * estimator runs for the loading and the settled paint), which is all the
 * assertion needs: the card's top edge must not depend on its height.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const VIEWPORT_HEIGHT = 800;
const CSS = [
    'base/reset.css',
    'base/variables.css',
    'base/typography.css',
    'components/buttons.css',
    'components/modals.css',
    'features/profile.css',
    'utilities/animations.css',
];

const window = new Window({ url: 'http://localhost/' });
const document = window.document;
window.innerHeight = VIEWPORT_HEIGHT;
globalThis.window = window;
globalThis.document = document;
globalThis.localStorage = window.localStorage;

for (const file of CSS) {
    const style = document.createElement('style');
    style.textContent = readFileSync(new URL(`../../src/css/${file}`, import.meta.url), 'utf8');
    document.head.appendChild(style);
}

const MODAL_HTML = `
    <div id="user-profile-modal" class="modal modal-profile">
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <div class="modal-header modal-header-has-close">
                <button class="close-btn" data-close aria-label="Close"><i class="ph ph-x"></i></button>
            </div>
            <div class="profile-content">
                <div class="profile-banner"></div>
                <div class="profile-avatar-section">
                    <div id="profile-avatar" class="profile-avatar"></div>
                    <div id="profile-presence-dot" class="profile-presence-dot"></div>
                </div>
                <div class="profile-info">
                    <h2 id="profile-username" class="profile-username">Loading...</h2>
                    <span id="profile-pronouns" class="profile-pronouns hidden"></span>
                    <span id="profile-user-id" class="profile-user-id"></span>
                    <div id="profile-status" class="profile-status"></div>
                </div>
                <div id="profile-badges" class="profile-badges hidden"></div>
                <div class="profile-details">
                    <div class="profile-detail-item">
                        <span class="detail-label">Joined</span>
                        <span id="profile-created-at" class="detail-value"></span>
                    </div>
                    <div class="profile-detail-item">
                        <span id="profile-local-time" class="detail-value"></span>
                    </div>
                </div>
                <div id="profile-actions" class="profile-actions"></div>
                <div id="profile-private-note-section" class="profile-private-note hidden" hidden></div>
            </div>
        </div>
    </div>
`;
document.body.innerHTML = MODAL_HTML;

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';
globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};
window.AppState = globalThis.AppState;
window.openModal = () => {};
window.closeModal = () => {};
window.showToast = () => {};
window.renderAvatar = () => {};
let resolveUser;
globalThis.PlexiAPI = {
    getUser: () => new Promise((resolve) => { resolveUser = resolve; }),
    getPresence: async () => ({ status: 'online', custom_status: 'Shipping' }),
    getUserProfile: async () => ({ pronouns: 'she/her' }),
    getPrivateNoteAboutUser: async () => ({ note: null }),
};
window.PlexiAPI = globalThis.PlexiAPI;

// The real loading markup (spinner + message) the profile paints.
await import('../../src/js/ui/loading.js');
const { showUserProfile } = await import('../../src/js/friends/profile/index.js');
const { stopProfileLocalTimeRefresh } = await import('../../src/js/profile-local-time.js');

// The open modal keeps a minute-aligned clock timer armed; stop it so the
// test process can exit instead of waiting for the event loop to drain.
after(() => {
    stopProfileLocalTimeRefresh(document.getElementById('profile-local-time'));
});

// ── box estimator ─────────────────────────────────────────────────────────
function length(value, fontSize = 16) {
    if (value == null) return null;
    // env() has no layout in happy-dom; the safe-area insets are 0 off-device.
    const v = String(value).trim().replace(/env\([^)]*\)/g, '0px');
    if (!v || v === 'auto' || v === 'none' || v === 'normal') return null;
    if (v === '0') return 0;
    let match = v.match(/^(-?\d*\.?\d+)px$/);
    if (match) return Number(match[1]);
    match = v.match(/^(-?\d*\.?\d+)rem$/);
    if (match) return Number(match[1]) * 16;
    match = v.match(/^(-?\d*\.?\d+)em$/);
    if (match) return Number(match[1]) * fontSize;
    match = v.match(/^(-?\d*\.?\d+)(dvh|vh)$/);
    if (match) return Number(match[1]) * VIEWPORT_HEIGHT / 100;
    if (v.startsWith('calc(')) {
        const expr = v.slice(5, -1).replace(/(-?\d*\.?\d+)(px|rem|em|dvh|vh)/g, (all, n, unit) => {
            const resolved = length(n + unit, fontSize);
            return resolved == null ? '0' : String(resolved);
        });
        if (!/^[\d\s.+\-*/()]+$/.test(expr)) return null;
        return Function(`"use strict"; return (${expr});`)();
    }
    return null;
}

function lineHeight(cs) {
    const fontSize = length(cs.fontSize) ?? 16;
    const value = cs.lineHeight;
    if (!value || value === 'normal') return fontSize * 1.2;
    const unitless = Number(value);
    if (Number.isFinite(unitless) && !String(value).endsWith('px')) return unitless * fontSize;
    return length(value, fontSize) ?? fontSize * 1.2;
}

const INLINE_TAGS = new Set(['SPAN', 'A', 'BUTTON', 'I', 'STRONG', 'EM', 'SVG']);

/** Border-box height plus vertical margins, from the resolved cascade. */
function boxHeight(el) {
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none') return 0;
    const margins = (length(cs.marginTop) ?? 0) + (length(cs.marginBottom) ?? 0);
    const padding = (length(cs.paddingTop) ?? 0) + (length(cs.paddingBottom) ?? 0);
    let content;
    const explicit = length(cs.height);
    if (explicit != null) {
        content = explicit;
    } else {
        const children = [...el.children].filter((child) => {
            const ccs = window.getComputedStyle(child);
            return ccs.display !== 'none' && ccs.position !== 'absolute' && ccs.position !== 'fixed';
        });
        const line = lineHeight(cs);
        if (children.length) {
            const heights = children.map(boxHeight);
            const row = cs.display.includes('flex') && (cs.flexDirection || 'row').startsWith('row');
            const inlineOnly = children.every((child) => INLINE_TAGS.has(child.tagName));
            content = row || inlineOnly
                ? Math.max(line, ...heights)
                : heights.reduce((a, b) => a + b, 0);
        } else {
            content = el.textContent.trim() ? line : 0;
        }
    }
    content = Math.max(content, length(cs.minHeight) ?? 0);
    const max = length(cs.maxHeight);
    if (max != null) content = Math.min(content, max);
    return content + padding + margins;
}

/** Where the card's top edge lands under the modal's flex alignment. */
function cardTop() {
    const modal = document.getElementById('user-profile-modal');
    const card = modal.querySelector('.modal-content');
    const modalCs = window.getComputedStyle(modal);
    const height = Math.min(boxHeight(card), VIEWPORT_HEIGHT);
    const align = modalCs.alignItems || 'normal';
    const padTop = length(modalCs.paddingTop) ?? 0;
    if (align === 'center') return Math.max(0, (VIEWPORT_HEIGHT - height) / 2);
    if (align === 'flex-end') return Math.max(0, VIEWPORT_HEIGHT - height - padTop);
    return padTop;
}

test('the async profile fill grows the card', async () => {
    const opening = showUserProfile(OTHER);
    await Promise.resolve();
    const loadingHeight = boxHeight(document.querySelector('#user-profile-modal .modal-content'));
    resolveUser({ id: OTHER, username: 'other', created_at: 1704067200000 });
    await opening;
    await Promise.resolve();
    const settledHeight = boxHeight(document.querySelector('#user-profile-modal .modal-content'));
    assert.ok(
        settledHeight > loadingHeight + 20,
        `the settled card must be meaningfully taller (loading ${loadingHeight}, settled ${settledHeight})`,
    );
});

test('the growing profile card keeps one top edge', async () => {
    const opening = showUserProfile(OTHER);
    await Promise.resolve();
    const loadingTop = cardTop();
    resolveUser({ id: OTHER, username: 'other', created_at: 1704067200000 });
    await opening;
    await Promise.resolve();
    const settledTop = cardTop();
    assert.equal(loadingTop, settledTop,
        'the card top must not depend on how much profile content has landed');
    assert.ok(loadingTop > 0, 'the anchored card still keeps a top offset instead of hugging the edge');
});
