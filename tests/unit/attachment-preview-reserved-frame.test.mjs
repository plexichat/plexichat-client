/**
 * Image/video message attachments must reserve their preview frame before the
 * media bytes arrive.
 *
 * MessageRenderer.renderAttachment() emits `<div class="attachment
 * attachment-image"><a class="attachment-preview-link"><img class="attachment-
 * preview loading"></a><div class="attachment-footer">…</div></div>` (and the
 * video equivalent). `.attachment-preview` only had max-width/max-height, so
 * its box was the media's intrinsic size: the 200x150 loading chip grew to
 * 400x300 for an 800x600 image (+150px) and to the 350px cap for a 600x900
 * portrait (+200px), pushing every later message down on load.
 *
 * happy-dom has no layout engine, so the estimator below resolves the real
 * stylesheet cascade (getComputedStyle for widths, paddings, gaps, caps) and
 * applies the CSS box rules for the one tree this test mounts. It is trusted
 * differentially: the same estimator runs for the loading paint and the
 * settled paint. happy-dom drops `aspect-ratio: var(--token)` from computed
 * style, so that single property is read from the matching CSSOM rules in
 * source order and its custom property resolved from variables.css.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const VIEWPORT_WIDTH = 900;
const NARROW_VIEWPORT_WIDTH = 320;
const MEDIA_INTRINSIC = { width: 800, height: 600 };

const window = new Window({ url: 'https://plexichat.example' });
const document = window.document;
globalThis.window = window;
globalThis.document = document;
globalThis.localStorage = window.localStorage;
globalThis.getAvatarColor = () => '#5865f2';
window.getAvatarColor = globalThis.getAvatarColor;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
window.getAvatarInitials = globalThis.getAvatarInitials;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.renderMarkdown = (text) => `<p>${String(text ?? '')}</p>`;
globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [], messages: {} };
window.AppState = globalThis.AppState;
globalThis.MessageParser = {};

const CSS_FILES = ['base/reset.css', 'base/variables.css', 'base/typography.css', 'features/messages.css'];
for (const file of CSS_FILES) {
    const style = document.createElement('style');
    style.textContent = readFileSync(new URL(`../../src/css/${file}`, import.meta.url), 'utf8');
    document.head.appendChild(style);
}
const VARIABLES_CSS = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;

// ── real markup, mounted in a real message row ───────────────────────────
const list = document.createElement('div');
list.className = 'messages-list';
document.body.appendChild(list);

function mountAttachment(html) {
    const row = document.createElement('div');
    row.className = 'message';
    row.innerHTML = '<div class="message-avatar"><span class="avatar-initials">A</span></div><div class="message-content"></div>';
    list.appendChild(row);
    row.querySelector('.message-content').innerHTML = html;
    return row;
}

const imagePreview = mountAttachment(
    MessageRenderer.renderAttachment('photo.png', 'https://cdn.example/photo.png'),
).querySelector('.attachment-preview');
const videoPreview = mountAttachment(
    MessageRenderer.renderAttachment('clip.mp4', 'https://cdn.example/clip.mp4'),
).querySelector('.attachment-preview');

// ── cascade helpers ──────────────────────────────────────────────────────
const TOKENS = new Map();
for (const match of VARIABLES_CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    TOKENS.set(match[1], match[2].trim());
}

/** Substitute `var(--token[, fallback])` the way the browser cascade would. */
function resolveVars(value) {
    let out = String(value ?? '');
    for (let i = 0; i < 5 && out.includes('var('); i += 1) {
        out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (all, name, fallback) => TOKENS.get(name) ?? fallback ?? '');
    }
    return out.trim();
}

/** Parse `16 / 9` (or a bare number) into a ratio. */
function parseRatio(value) {
    const match = /^(\d*\.?\d+)\s*(?:\/\s*(\d*\.?\d+))?$/.exec(String(value).trim());
    if (!match) return null;
    const denominator = match[2] == null ? 1 : Number(match[2]);
    return denominator ? Number(match[1]) / denominator : null;
}

/**
 * The element's aspect ratio: computed style when happy-dom keeps it, else the
 * last matching declaration in the CSSOM (source order), with tokens resolved.
 */
function aspectRatioOf(el) {
    const candidates = [];
    const computed = window.getComputedStyle(el).aspectRatio;
    if (computed && computed !== 'auto') candidates.push(computed);
    for (const sheet of document.styleSheets) {
        for (const rule of sheet.cssRules) {
            if (!rule.selectorText || !rule.style) continue;
            const matches = (() => {
                try { return el.matches(rule.selectorText); } catch { return false; }
            })();
            if (!matches) continue;
            const declared = rule.style.getPropertyValue('aspect-ratio');
            if (declared) candidates.push(declared);
        }
    }
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
        const ratio = parseRatio(resolveVars(candidates[i]));
        if (ratio) return ratio;
    }
    return null;
}

/** A CSS length in px, or a percentage of `base`; null for auto/normal/none. */
function length(value, { fontSize = 16, base = null } = {}) {
    if (value == null) return null;
    const v = String(value).trim();
    if (!v || v === 'auto' || v === 'none' || v === 'normal') return null;
    if (v === '0') return 0;
    let match = v.match(/^(-?\d*\.?\d+)px$/);
    if (match) return Number(match[1]);
    match = v.match(/^(-?\d*\.?\d+)rem$/);
    if (match) return Number(match[1]) * 16;
    match = v.match(/^(-?\d*\.?\d+)em$/);
    if (match) return Number(match[1]) * fontSize;
    match = v.match(/^(-?\d*\.?\d+)%$/);
    if (match) return base == null ? null : (Number(match[1]) / 100) * base;
    return null;
}

function lineHeight(cs) {
    const fontSize = length(cs.fontSize) ?? 16;
    const value = cs.lineHeight;
    if (!value || value === 'normal') return fontSize * 1.2;
    const unitless = Number(value);
    if (Number.isFinite(unitless) && !String(value).endsWith('px')) return unitless * fontSize;
    return length(value, { fontSize }) ?? fontSize * 1.2;
}

/** Used width of a box inside `available`: explicit width, else content width. */
function usedWidth(el, available) {
    const cs = window.getComputedStyle(el);
    const explicit = length(cs.width, { base: available });
    const max = length(cs.maxWidth, { base: available }) ?? Infinity;
    const min = length(cs.minWidth, { base: available }) ?? 0;
    const width = explicit ?? available;
    return Math.max(Math.min(width, max), min);
}

/** Width the message row leaves for its content at a given viewport width. */
function messageContentWidth(viewportWidth) {
    const message = document.querySelector('.message');
    const mcs = window.getComputedStyle(message);
    let available = viewportWidth;
    available -= (length(mcs.paddingLeft) ?? 0) + (length(mcs.paddingRight) ?? 0);
    available -= length(mcs.columnGap) ?? length(mcs.gap) ?? 0;
    available -= usedWidth(message.querySelector('.message-avatar'), available);
    return available;
}

/**
 * Border box of one attachment preview: the card's definite width (capped by
 * the row), the preview's width share, its aspect ratio, and the height caps.
 * Intrinsic media dimensions are only consulted when CSS leaves the box auto,
 * which is exactly the pre-fix behaviour the differential is meant to catch.
 */
function previewFrame(viewportWidth, preview) {
    const available = messageContentWidth(viewportWidth);
    const card = preview.closest('.attachment');
    const cardCs = window.getComputedStyle(card);
    const cardMax = length(cardCs.maxWidth, { base: available }) ?? Infinity;
    let cardWidth = length(cardCs.width, { base: available }) ?? available;
    cardWidth = Math.min(cardWidth, cardMax, available);

    const cs = window.getComputedStyle(preview);
    const maxWidth = length(cs.maxWidth, { base: cardWidth }) ?? Infinity;
    const minWidth = length(cs.minWidth, { base: cardWidth }) ?? 0;
    const intrinsicWidth = Number(preview.getAttribute('width')) || 0;
    const intrinsicHeight = Number(preview.getAttribute('height')) || 0;

    let width = length(cs.width, { base: cardWidth });
    if (width == null) width = intrinsicWidth || minWidth;
    width = Math.max(Math.min(width, maxWidth), minWidth);

    const ratio = aspectRatioOf(preview);
    let height;
    if (ratio) height = width / ratio;
    else if (intrinsicWidth && intrinsicHeight) height = width / (intrinsicWidth / intrinsicHeight);
    else height = Math.max(lineHeight(cs), length(cs.minHeight) ?? 0);

    const maxHeight = length(cs.maxHeight, { base: cardWidth }) ?? Infinity;
    const minHeight = length(cs.minHeight, { base: cardWidth }) ?? 0;
    return { width, height: Math.max(Math.min(height, maxHeight), minHeight) };
}

function setIntrinsic(preview, width, height) {
    preview.setAttribute('width', String(width));
    preview.setAttribute('height', String(height));
}

function clearIntrinsic(preview) {
    preview.removeAttribute('width');
    preview.removeAttribute('height');
}

const MEDIA = [
    ['image attachment', imagePreview],
    ['video attachment', videoPreview],
];

// ── assertions ──────────────────────────────────────────────────────────
test('the media frame reserves a usable box before the bytes arrive', () => {
    for (const [name, preview] of MEDIA) {
        const frame = previewFrame(VIEWPORT_WIDTH, preview);
        assert.ok(frame.width > 100, `${name}: the frame must reserve a usable width, got ${frame.width}`);
        assert.ok(frame.height > 50, `${name}: the frame must reserve a usable height, got ${frame.height}`);
    }
});

test('the frame keeps its geometry when the media intrinsic size lands', () => {
    for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
        for (const [name, preview] of MEDIA) {
            const loading = previewFrame(viewport, preview);
            setIntrinsic(preview, MEDIA_INTRINSIC.width, MEDIA_INTRINSIC.height);
            const settled = previewFrame(viewport, preview);
            clearIntrinsic(preview);
            assert.equal(
                settled.width,
                loading.width,
                `${name} at ${viewport}px: the frame must not change width (loading ${loading.width}, settled ${settled.width})`,
            );
            assert.equal(
                settled.height,
                loading.height,
                `${name} at ${viewport}px: the frame must not change height (loading ${loading.height}, settled ${settled.height})`,
            );
        }
    }
});

test('the loaded media is contained in the reserved frame, never cropped', () => {
    for (const [name, preview] of MEDIA) {
        assert.equal(window.getComputedStyle(preview).objectFit, 'contain', `${name}: the whole media stays visible`);
    }
});

test('the frame is bounded: image 4:3, video 16:9, height capped at 350px', () => {
    assert.equal(aspectRatioOf(imagePreview), 4 / 3, 'image previews reserve the common photo shape');
    assert.equal(aspectRatioOf(videoPreview), 16 / 9, 'video previews reserve the shared --aspect-video ratio');
    for (const [name, preview] of MEDIA) {
        assert.equal(length(window.getComputedStyle(preview).maxHeight), 350, `${name}: the frame keeps the 350px cap`);
        for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
            const frame = previewFrame(viewport, preview);
            assert.ok(frame.height <= 350, `${name} at ${viewport}px: portrait media must stay bounded, got ${frame.height}`);
        }
    }
});
