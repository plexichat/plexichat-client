/**
 * Windows High Contrast / `forced-colors: active` open header-action
 * regression.
 *
 * `.header-action-btn.active` is the open state of the header toggle
 * buttons: the mobile members toggle (`#mobile-members-btn`, toggled with
 * `.active` and mirrored to aria-expanded in mobile.js
 * `setMembersButtonState`) and the artifacts pane toggle (the same
 * `.active` toggle in artifacts.js, already redrawn by its id rule in
 * artifacts.css). The members button carries the `header-action-btn`
 * class, keeps the same Phosphor users glyph whether open or closed, and
 * its only open marker is the author `--accent-soft` fill, the
 * `--accent-ink` and a transparent border edge. forced-colors collapses
 * the fill to Canvas, the ink to CanvasText and forces the transparent
 * edge opaque, so the open members button becomes visually identical to
 * its idle header siblings - the same collapse the pressed voice-toggle
 * fix (4a05aa94) removed there. Re-audit after that fix: the remaining
 * voice/tool/view toggles (whiteboard tools, PlexiScript toolbar,
 * PlexiScribe ribbon/find-option, PlexiSum format/conflict-choice,
 * launcher and PlexiStash view toggles, PlexiBoard tools/templates) all
 * redraw in forced-colors or pin a check glyph, and the user-panel
 * mic/deafen toggles swap their slash glyphs; the header members toggle
 * did not.
 *
 * buttons.css now redraws the open header action button with Highlight /
 * HighlightText plus a real 1px CanvasText border (the base edge width),
 * so the outer geometry is unchanged and the normal theme is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/buttons.css', import.meta.url),
    'utf8',
);
const mobileJs = readFileSync(
    new URL('../../src/js/mobile.js', import.meta.url),
    'utf8',
);
const appHtml = readFileSync(
    new URL('../../src/app.html', import.meta.url),
    'utf8',
);

const baseSelector = '.header-action-btn';
const activeSelector = '.header-action-btn.active';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Body of the forced-colors media block whose prelude text covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('active is the live open marker on the mobile members header toggle', () => {
    assert.equal(mobileJs.includes("document.getElementById('mobile-members-btn')"), true,
        'mobile.js resolves the members toggle by id');
    assert.equal(mobileJs.includes("btn.classList.toggle('active', isOpen);"), true,
        'mobile.js toggles .active on the members toggle');
    assert.equal(mobileJs.includes("btn.setAttribute('aria-expanded', String(Boolean(isOpen)));"), true,
        'mobile.js mirrors aria-expanded for the members toggle');
    assert.equal(appHtml.includes('class="header-action-btn mobile-members-btn hidden"'), true,
        'the members toggle carries the .header-action-btn class');
    assert.equal(appHtml.includes('id="mobile-members-btn"'), true,
        'app.html ships the members toggle button');
    assert.equal(appHtml.includes('ph ph-users'), true,
        'the members glyph is fixed per control, so it cannot signal state');
});

test('normal-theme open state carries author colours only on the base 1px edge', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(/border:\s*1px\s+solid\s+var\(--border\)\s*;/.test(base), true,
        'the idle header button carries a 1px solid edge');
    assert.equal(active.includes('background: var(--accent-soft);'), true,
        'the open fill is an author colour that collapses to Canvas');
    assert.equal(active.includes('color: var(--accent-ink);'), true,
        'the open ink is the author themed token');
    assert.equal(active.includes('border-color: transparent;'), true,
        'the open edge is transparent, which forced-colors forces opaque');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the open state declares no border width of its own');
});

test('forced-colors redraws the open button with system colours at the same box geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the open header action button');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the open button a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'glyph ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 1px CanvasText border matches the base edge width');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent-soft);'), true,
        'the base rule still uses its original author fill');
    assert.equal(active.includes('Highlight'), false,
        'the base rule gained no system colours outside forced-colors');
});
