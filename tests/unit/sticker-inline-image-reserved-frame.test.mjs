/**
 * Stickers and inline image embeds must reserve their frame before the media
 * bytes arrive.
 *
 * MessageParser.renderStickerEmbed() emits `<div class="message-sticker"
 * style="max-width:160px;max-height:160px"><img …></div>` and inline image
 * URLs emit `<div class="attachment attachment-image inline-image"><a><img
 * class="attachment-preview loading"></a></div>`. Both wrappers only had
 * max-width/max-height (or nothing), so they reserved no height until the
 * lazy image landed: the message row grew by the painted media (+130px for
 * every sticker, +160.5px for an 800x600 inline image and +200px for a
 * 600x900 portrait one at 900px), and a portrait sticker painted 160x320
 * outside its 160px cap because `max-height: 100%` resolved against an
 * auto-height wrapper. Stickers now reserve their exact square cap and inline
 * images reserve the 4:3 frame the loading chip already implied.
 *
 * happy-dom has no layout engine, so the estimator below resolves the real
 * stylesheet cascade (getComputedStyle for widths, paddings, gaps, caps) and
 * applies the CSS box rules for the one tree this test mounts. It is trusted
 * differentially: the same estimator runs for the loading paint and the
 * settled paint. `aspect-ratio` is read from the matching CSSOM rules in
 * source order because happy-dom drops it from computed style.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const VIEWPORT_WIDTH = 900;
const MID_VIEWPORT_WIDTH = 500;
const NARROW_VIEWPORT_WIDTH = 320;
const VIEWPORTS = [VIEWPORT_WIDTH, MID_VIEWPORT_WIDTH, NARROW_VIEWPORT_WIDTH];
const STICKER_SQUARE = { width: 320, height: 320 };
const STICKER_PORTRAIT = { width: 200, height: 400 };
const INLINE_LANDSCAPE = { width: 800, height: 600 };
const INLINE_PORTRAIT = { width: 600, height: 900 };

const window = new Window({ url: 'https://plexichat.example' });
const document = window.document;
globalThis.window = window;
globalThis.document = document;
globalThis.localStorage = window.localStorage;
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

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

// ── real markup, mounted in real message rows ───────────────────────────
const list = document.createElement('div');
list.className = 'messages-list';
document.body.appendChild(list);

function mountRow(html) {
    const row = document.createElement('div');
    row.className = 'message';
    row.innerHTML = '<div class="message-avatar"><span class="avatar-initials">A</span></div><div class="message-content"></div>';
    list.appendChild(row);
    row.querySelector('.message-content').innerHTML = html;
    return row;
}

const stickerRow = mountRow(MessageParser.renderStickerEmbed({
    type: 'sticker', url: 'https://cdn.example/sticker.png', title: 'wave',
}));
const inlineRow = mountRow(MessageParser.renderMessageContent('https://cdn.example/photo.png'));

const stickerFrameEl = stickerRow.querySelector('.message-sticker');
const stickerImg = stickerFrameEl.querySelector('img');
const inlineImg = inlineRow.querySelector('.attachment-preview');

// ── cascade helpers ──────────────────────────────────────────────────────
/** Parse `1 / 1` (or a bare number) into a ratio. */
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
    if (!v || v === 'auto' || v === 'none' || v === 'normal' || v === 'fit-content') return null;
    if (v === '0') return 0;
    let match = v.match(/^(-?\d*\.?\d+)px$/);
    if (match) return Number(match[1]);
    match = v.match(/^(-?\d*\.?\d+)%$/);
    if (match) return base == null ? null : (Number(match[1]) / 100) * base;
    return null;
}

function clamp(value, min, max) {
    return Math.max(Math.min(value, max), min);
}

/** Width the message row leaves for its content at a given viewport width. */
function messageContentWidth(viewportWidth) {
    const message = document.querySelector('.message');
    const mcs = window.getComputedStyle(message);
    let available = viewportWidth;
    available -= (length(mcs.paddingLeft) ?? 0) + (length(mcs.paddingRight) ?? 0);
    available -= length(mcs.columnGap) ?? length(mcs.gap) ?? 0;
    const avatar = message.querySelector('.message-avatar');
    const acs = window.getComputedStyle(avatar);
    const avatarWidth = length(acs.width) ?? 38;
    available -= clamp(avatarWidth, length(acs.minWidth) ?? 0, length(acs.maxWidth) ?? Infinity);
    return available;
}

/**
 * Border box of the sticker frame and of the image painted inside it.
 * Intrinsic dimensions are only consulted when CSS leaves a size auto, which
 * is exactly the pre-fix behaviour the differential is meant to catch.
 */
function stickerBox(viewportWidth, intrinsic) {
    const available = messageContentWidth(viewportWidth);
    const cs = window.getComputedStyle(stickerFrameEl);
    const maxWidth = length(cs.maxWidth, { base: available }) ?? Infinity;
    const minWidth = length(cs.minWidth, { base: available }) ?? 0;
    let width = length(cs.width, { base: available });
    if (width == null) width = available;
    width = clamp(width, minWidth, maxWidth);

    const ratio = aspectRatioOf(stickerFrameEl);
    const maxHeight = length(cs.maxHeight, { base: width }) ?? Infinity;
    const minHeight = length(cs.minHeight, { base: width }) ?? 0;
    const definiteHeight = ratio != null;
    const frameHeight = ratio ? clamp(width / ratio, minHeight, maxHeight) : null;

    const ics = window.getComputedStyle(stickerImg);
    const imgMaxWidth = length(ics.maxWidth, { base: width }) ?? Infinity;
    let imgWidth = length(ics.width, { base: width });
    if (imgWidth == null) imgWidth = intrinsic ? Math.min(intrinsic.width, width) : 0;
    imgWidth = Math.min(imgWidth, imgMaxWidth);

    const imgHeightBase = definiteHeight ? frameHeight : null;
    let imgHeight = length(ics.height, { base: imgHeightBase });
    if (imgHeight == null) {
        imgHeight = intrinsic ? imgWidth / (intrinsic.width / intrinsic.height) : 0;
    }
    imgHeight = Math.min(imgHeight, length(ics.maxHeight, { base: imgHeightBase }) ?? Infinity);

    const height = ratio ? frameHeight : Math.min(imgHeight, maxHeight);
    return { width, height, imgWidth, imgHeight };
}

/**
 * Border box of the inline image frame. The card is `fit-content` on HEAD and
 * gets a definite width from the fix, so the card width is resolved first and
 * the image then fills it (or keeps its intrinsic/chip size).
 */
function inlineBox(viewportWidth, intrinsic) {
    const available = messageContentWidth(viewportWidth);
    const card = inlineImg.closest('.attachment');
    const cardCs = window.getComputedStyle(card);
    const cardMax = length(cardCs.maxWidth, { base: available }) ?? Infinity;

    const cs = window.getComputedStyle(inlineImg);
    let cardWidth = length(cardCs.width, { base: available });
    if (cardWidth == null) {
        // fit-content: shrink to the preview's used width.
        let previewWidth = length(cs.width, { base: available });
        if (previewWidth == null) {
            previewWidth = intrinsic ? intrinsic.width : (length(cs.minWidth) ?? 0);
        }
        cardWidth = previewWidth;
    }
    cardWidth = Math.min(cardWidth, cardMax, available);

    const maxWidth = length(cs.maxWidth, { base: cardWidth }) ?? Infinity;
    const minWidth = length(cs.minWidth, { base: cardWidth }) ?? 0;
    let width = length(cs.width, { base: cardWidth });
    if (width == null) width = intrinsic ? intrinsic.width : minWidth;
    width = clamp(width, minWidth, maxWidth);

    const ratio = aspectRatioOf(inlineImg);
    const maxHeight = length(cs.maxHeight, { base: width }) ?? Infinity;
    const minHeight = length(cs.minHeight, { base: width }) ?? 0;
    let height;
    if (ratio) height = width / ratio;
    else if (intrinsic) height = width / (intrinsic.width / intrinsic.height);
    else height = minHeight;
    height = clamp(height, minHeight, maxHeight);
    return { width, height, cardWidth };
}

// ── assertions ──────────────────────────────────────────────────────────
test('the sticker frame reserves the exact square cap before the bytes arrive', () => {
    const frame = stickerBox(VIEWPORT_WIDTH, null);
    assert.equal(frame.width, 160, 'the sticker cap is 160px wide');
    assert.equal(frame.height, 160, 'the square cap reserves its full height up front');
    assert.equal(aspectRatioOf(stickerFrameEl), 1, 'stickers reserve a square');
    for (const viewport of VIEWPORTS) {
        const box = stickerBox(viewport, null);
        assert.ok(box.width > 0 && box.height > 0, `at ${viewport}px the frame must reserve a usable box`);
        assert.equal(box.width, box.height, `at ${viewport}px the reserved frame stays square`);
    }
});

test('the sticker frame keeps its geometry for square and portrait art', () => {
    for (const viewport of VIEWPORTS) {
        const loading = stickerBox(viewport, null);
        for (const [name, intrinsic] of [['square', STICKER_SQUARE], ['portrait', STICKER_PORTRAIT]]) {
            const settled = stickerBox(viewport, intrinsic);
            assert.equal(settled.width, loading.width,
                `${name} sticker at ${viewport}px: the frame must not change width`);
            assert.equal(settled.height, loading.height,
                `${name} sticker at ${viewport}px: the frame must not change height`);
            assert.ok(settled.imgWidth <= settled.width,
                `${name} sticker at ${viewport}px: the image must not exceed the frame width`);
            assert.ok(settled.imgHeight <= settled.height,
                `${name} sticker at ${viewport}px: the image must not paint past the frame height`);
        }
    }
});

test('the inline image frame reserves a usable box before the bytes arrive', () => {
    for (const viewport of VIEWPORTS) {
        const frame = inlineBox(viewport, null);
        assert.ok(frame.width > 100, `at ${viewport}px the frame must reserve a usable width, got ${frame.width}`);
        assert.ok(frame.height > 50, `at ${viewport}px the frame must reserve a usable height, got ${frame.height}`);
        assert.equal(aspectRatioOf(inlineImg), 4 / 3, 'inline images reserve the common photo shape');
        assert.ok(frame.height <= 350, `at ${viewport}px the frame stays under the cap, got ${frame.height}`);
    }
});

test('the inline image frame keeps its geometry for landscape and portrait media', () => {
    for (const viewport of VIEWPORTS) {
        for (const [name, intrinsic] of [['landscape', INLINE_LANDSCAPE], ['portrait', INLINE_PORTRAIT]]) {
            const loading = inlineBox(viewport, null);
            const settled = inlineBox(viewport, intrinsic);
            assert.equal(settled.width, loading.width,
                `${name} inline image at ${viewport}px: the frame must not change width`);
            assert.equal(settled.height, loading.height,
                `${name} inline image at ${viewport}px: the frame must not change height`);
            assert.ok(settled.height <= 350,
                `${name} inline image at ${viewport}px: the frame stays bounded, got ${settled.height}`);
        }
    }
});
