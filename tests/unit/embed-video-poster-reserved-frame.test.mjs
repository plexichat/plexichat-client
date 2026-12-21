/**
 * Video/gifv link previews must reserve the poster frame before it loads.
 *
 * MessageParser.renderGenericEmbed() emits `<div class="embed-video-poster">
 * <a><img src="…"></a><span class="embed-video-badge">…</span></div>` beside
 * the `.embed-body` text column. The frame's width used to be the <img>'s
 * intrinsic width and it had no aspect ratio, so while the poster was in
 * flight the card was a one-line text row; when the bytes arrived the row grew
 * to the full poster height and pushed every later message down (CLS on every
 * video/gifv preview).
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
const POSTER_INTRINSIC = { width: 480, height: 360 };

const window = new Window({ url: 'https://plexichat.example' });
const document = window.document;
globalThis.window = window;
globalThis.document = document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
window.EmojiPicker = globalThis.EmojiPicker;

const CSS_FILES = ['base/reset.css', 'base/variables.css', 'base/typography.css', 'features/messages.css'];
for (const file of CSS_FILES) {
    const style = document.createElement('style');
    style.textContent = readFileSync(new URL(`../../src/css/${file}`, import.meta.url), 'utf8');
    document.head.appendChild(style);
}
const VARIABLES_CSS = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

// ── real markup, mounted in a real message row ───────────────────────────
const list = document.createElement('div');
list.className = 'messages-list';
document.body.appendChild(list);
const row = document.createElement('div');
row.className = 'message';
row.innerHTML = '<div class="message-avatar"><span class="avatar-initials">A</span></div><div class="message-content"></div>';
list.appendChild(row);
row.querySelector('.message-content').innerHTML = MessageParser.renderGenericEmbed({
    type: 'video',
    title: 'A video',
    url: 'https://example.com/watch',
    description: 'A description that wraps inside the text column.',
    thumbnail: { url: 'https://cdn.example/poster.jpg' },
});

const poster = document.querySelector('.embed-video-poster');
const posterImg = poster.querySelector('img');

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
    let width = explicit;
    if (width == null && el.tagName === 'IMG') {
        width = Number(el.getAttribute('width')) || 0;
    }
    if (width == null) width = available;
    return Math.max(Math.min(width, max), min);
}

/** Content width of the `.embed-content` row for a given viewport width. */
function embedRowWidth(viewportWidth) {
    const message = document.querySelector('.message');
    const mcs = window.getComputedStyle(message);
    let available = viewportWidth;
    available -= (length(mcs.paddingLeft) ?? 0) + (length(mcs.paddingRight) ?? 0);
    available -= length(mcs.columnGap) ?? length(mcs.gap) ?? 0;
    available -= usedWidth(message.querySelector('.message-avatar'), available);

    const card = document.querySelector('.message-embed');
    const cardMax = length(window.getComputedStyle(card).maxWidth, { base: available });
    if (cardMax != null) available = Math.min(available, cardMax);

    const ecs = window.getComputedStyle(card.querySelector('.embed-content'));
    available -= (length(ecs.paddingLeft) ?? 0) + (length(ecs.paddingRight) ?? 0);
    return available;
}

/** Border-box of the poster frame: width share, aspect ratio, caps. */
function posterFrame(viewportWidth) {
    const rowWidth = embedRowWidth(viewportWidth);
    const cs = window.getComputedStyle(poster);
    const maxWidth = length(cs.maxWidth, { base: rowWidth }) ?? Infinity;
    const minWidth = length(cs.minWidth, { base: rowWidth }) ?? 0;
    const intrinsicWidth = Number(posterImg.getAttribute('width')) || 0;
    const intrinsicHeight = Number(posterImg.getAttribute('height')) || 0;

    let width = length(cs.width, { base: rowWidth });
    if (width == null) width = Math.min(intrinsicWidth, maxWidth);
    width = Math.max(Math.min(width, maxWidth), minWidth);

    const ratio = aspectRatioOf(poster);
    const imageHeight = intrinsicWidth && intrinsicHeight ? width / (intrinsicWidth / intrinsicHeight) : 0;
    const height = ratio ? width / ratio : Math.max(imageHeight, lineHeight(cs));
    const maxHeight = length(cs.maxHeight, { base: rowWidth }) ?? Infinity;
    const minHeight = length(cs.minHeight, { base: rowWidth }) ?? 0;
    return { width, height: Math.max(Math.min(height, maxHeight), minHeight) };
}

function setPosterIntrinsic(width, height) {
    posterImg.setAttribute('width', String(width));
    posterImg.setAttribute('height', String(height));
}

function clearPosterIntrinsic() {
    posterImg.removeAttribute('width');
    posterImg.removeAttribute('height');
}

// ── assertions ──────────────────────────────────────────────────────────
test('the poster frame reserves a real box before the image lands', () => {
    const frame = posterFrame(VIEWPORT_WIDTH);
    assert.ok(frame.width > 100, `the frame must reserve a usable width, got ${frame.width}`);
    assert.ok(frame.height > 50, `the frame must reserve a usable height, got ${frame.height}`);
});

test('the poster frame keeps its height when the intrinsic size lands', () => {
    for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
        const loading = posterFrame(viewport);
        setPosterIntrinsic(POSTER_INTRINSIC.width, POSTER_INTRINSIC.height);
        const settled = posterFrame(viewport);
        clearPosterIntrinsic();
        assert.equal(
            settled.height,
            loading.height,
            `at ${viewport}px the poster frame must not grow (loading ${loading.height}, settled ${settled.height})`,
        );
    }
});

test('the loaded poster fills the reserved frame instead of sizing it', () => {
    const cs = window.getComputedStyle(posterImg);
    assert.equal(cs.width, '100%', 'poster image fills the frame width');
    assert.equal(cs.height, '100%', 'poster image fills the frame height');
    assert.equal(cs.objectFit, 'cover', 'poster covers the frame without distortion');
});

test('the frame uses the shared 16:9 video ratio', () => {
    assert.equal(aspectRatioOf(poster), 16 / 9, 'reserve the ratio --aspect-video defines');
});
