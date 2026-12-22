/**
 * Generic embed main images must reserve their frame before the bytes arrive.
 *
 * MessageParser.renderGenericEmbed() emits `<div class="embed-image"><img
 * src="…"></div>` inside the `.embed-body` text column. `.embed-image` had no
 * CSS rule at all and the img was `height: auto`, so the card grew by the
 * image's full height on load: +190px for a standard 1200x630 OG image and
 * +724px for a 600x1200 portrait one at a 900px viewport, pushing every later
 * message down (CLS on every link preview). The wrapper now reserves the Open
 * Graph large-card ratio with a max-height bound, and the image is contained
 * in that frame so non-standard portrait art stays visible without growing
 * the row.
 *
 * happy-dom has no layout engine, so the estimator below resolves the real
 * stylesheet cascade (getComputedStyle for widths, paddings, gaps, caps) and
 * applies the CSS box rules for the one tree this test mounts. It is trusted
 * differentially: the same estimator runs for the loading paint and the
 * settled paint.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const VIEWPORT_WIDTH = 900;
const NARROW_VIEWPORT_WIDTH = 320;
const OG_INTRINSIC = { width: 1200, height: 630 };
const PORTRAIT_INTRINSIC = { width: 600, height: 1200 };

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
    type: 'link',
    url: 'https://example.com/article',
    title: 'An open graph card',
    description: 'A description that wraps inside the embed body column.',
    image: { url: 'https://cdn.example/og-image.png' },
    footer: { text: 'example.com' },
});

const embedImage = document.querySelector('.embed-image');
const embedImg = embedImage.querySelector('img');

// ── cascade helpers ──────────────────────────────────────────────────────
/** Parse `1200 / 630` (or a bare number) into a ratio. */
function parseRatio(value) {
    const match = /^(\d*\.?\d+)\s*(?:\/\s*(\d*\.?\d+))?$/.exec(String(value).trim());
    if (!match) return null;
    const denominator = match[2] == null ? 1 : Number(match[2]);
    return denominator ? Number(match[1]) / denominator : null;
}

/**
 * The element's aspect ratio: computed style when happy-dom keeps it, else the
 * last matching declaration in the CSSOM (source order).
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
        const ratio = parseRatio(candidates[i]);
        if (ratio) return ratio;
    }
    return null;
}

/** A CSS length in px, or a percentage of `base`; null for auto/normal/none. */
function length(value, { base = null } = {}) {
    if (value == null) return null;
    const v = String(value).trim();
    if (!v || v === 'auto' || v === 'none' || v === 'normal') return null;
    if (v === '0') return 0;
    let match = v.match(/^(-?\d*\.?\d+)px$/);
    if (match) return Number(match[1]);
    match = v.match(/^(-?\d*\.?\d+)%$/);
    if (match) return base == null ? null : (Number(match[1]) / 100) * base;
    return null;
}

/** Used width of a box inside `available`: explicit width, else replaced content. */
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

/**
 * Border box of the reserved image frame: the wrapper is a block, so its width
 * is the row width; its height is the aspect ratio (when declared) or the
 * replaced image's intrinsic-derived height, then clamped by max-height.
 * Intrinsic dimensions are only consulted when CSS leaves the height to the
 * media, which is exactly the pre-fix behaviour the differential catches.
 */
function imageFrame(viewportWidth) {
    const rowWidth = embedRowWidth(viewportWidth);
    const cs = window.getComputedStyle(embedImage);
    const width = rowWidth;
    const intrinsicWidth = Number(embedImg.getAttribute('width')) || 0;
    const intrinsicHeight = Number(embedImg.getAttribute('height')) || 0;
    const ratio = aspectRatioOf(embedImage);
    const naturalHeight = intrinsicWidth && intrinsicHeight ? width / (intrinsicWidth / intrinsicHeight) : 0;
    const height = ratio ? width / ratio : naturalHeight;
    const maxHeight = length(cs.maxHeight, { base: width }) ?? Infinity;
    const imgWidth = usedWidth(embedImg, width);
    const imgHeight = Math.min(
        ratio ? imgWidth / ratio : imgWidth / (intrinsicWidth / intrinsicHeight || 1),
        maxHeight,
    );
    return { width, height: Math.min(height, maxHeight), imgWidth, imgHeight };
}

function setIntrinsic(width, height) {
    embedImg.setAttribute('width', String(width));
    embedImg.setAttribute('height', String(height));
}

function clearIntrinsic() {
    embedImg.removeAttribute('width');
    embedImg.removeAttribute('height');
}

// ── assertions ──────────────────────────────────────────────────────────
test('the embed image frame reserves a usable box before the bytes arrive', () => {
    const frame = imageFrame(VIEWPORT_WIDTH);
    assert.ok(frame.width > 100, `the frame must reserve a usable width, got ${frame.width}`);
    assert.ok(frame.height > 50, `the frame must reserve a usable height, got ${frame.height}`);
});

test('the frame keeps its geometry when the image intrinsic size lands', () => {
    for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
        for (const [name, intrinsic] of [
            ['landscape OG', OG_INTRINSIC],
            ['portrait', PORTRAIT_INTRINSIC],
        ]) {
            const loading = imageFrame(viewport);
            setIntrinsic(intrinsic.width, intrinsic.height);
            const settled = imageFrame(viewport);
            clearIntrinsic();
            assert.equal(
                settled.height,
                loading.height,
                `${name} at ${viewport}px: the frame must not change height (loading ${loading.height}, settled ${settled.height})`,
            );
        }
    }
});

test('the loaded image is contained inside the reserved frame', () => {
    assert.equal(window.getComputedStyle(embedImg).objectFit, 'contain', 'the whole image stays visible');
    assert.equal(window.getComputedStyle(embedImg).maxHeight, '100%', 'the image cannot outgrow the frame');
    for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
        setIntrinsic(PORTRAIT_INTRINSIC.width, PORTRAIT_INTRINSIC.height);
        const frame = imageFrame(viewport);
        clearIntrinsic();
        assert.ok(frame.imgWidth <= frame.width, `at ${viewport}px the image must not exceed the frame width`);
        assert.ok(frame.imgHeight <= frame.height, `at ${viewport}px the image must not exceed the frame height`);
    }
});

test('the frame uses the OG large-card ratio and a max-height bound', () => {
    assert.equal(aspectRatioOf(embedImage), 1200 / 630, 'reserve the Open Graph large-card ratio');
    assert.equal(length(window.getComputedStyle(embedImage).maxHeight), 320, 'portrait media stays bounded');
    for (const viewport of [VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH]) {
        const frame = imageFrame(viewport);
        assert.ok(frame.height > 0, `at ${viewport}px the frame must reserve height`);
        assert.ok(frame.height <= 320, `at ${viewport}px the frame must stay bounded, got ${frame.height}`);
    }
});
