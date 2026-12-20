/**
 * Windows High Contrast / `forced-colors: active` toast severity markers.
 *
 * One-shot toasts (`toast <type>`, emitted by ui/toast.js, settings/utils.js,
 * modules/settings/settings-ui.js, ui/markdown.js) carry their severity as a
 * left-border colour plus a `::before` shape marker (disc / square / triangle
 * / diamond) added for WCAG 1.4.1. The marker fills are author colour tokens
 * (`--success` / `--error` / `--accent`), which forced-colors repaints to the
 * system Canvas colour: the disc, square and diamond disappear against the
 * Canvas toast surface and success/error/info look identical again. toast.css
 * now repaints those fills with CanvasText (and pins the warning triangle's
 * border colour) inside a forced-colors block. Normal theming is untouched.
 *
 * Stylesheet text only: scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/toast.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = pattern.exec(source)) !== null) {
        // Skip a grouped prelude item: the selector is preceded by a comma.
        let prev = match.index + match[0].indexOf(selector) - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = match.index + match[0].length - 1;
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found`);
}

/** Body of the forced-colors media block that covers `selector`. */
function forcedColorsBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${selector}`);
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
        if (body.includes(selector)) return body;
        from = close + 1;
    }
}

test('normal-theme severity cues are author-coloured fill/border shapes', () => {
    const toast = ruleFor(css, '.toast');
    assert.match(toast, /background:\s*var\(--bg-elevated\)\s*;/,
        'the toast surface is an author background forced-colors repaints');

    assert.match(ruleFor(css, '.toast.success::before'),
        /background:\s*var\(--success\)\s*;/);
    assert.match(ruleFor(css, '.toast.error::before'),
        /background:\s*var\(--error\)\s*;/);
    assert.match(ruleFor(css, '.toast.info::before'),
        /background:\s*var\(--accent\)\s*;/);

    const warning = ruleFor(css, '.toast.warning::before');
    assert.match(warning, /border-bottom:\s*9px solid var\(--warning\)\s*;/,
        'the warning triangle is drawn with an author border colour');
    assert.match(warning, /background:\s*transparent\s*;/);
});

test('forced-colors repaints every severity marker with a system colour', () => {
    const block = forcedColorsBlockFor(css, '.toast.success::before');

    assert.match(
        block,
        /\.toast\.success::before,\s*\.toast\.error::before,\s*\.toast\.info::before\s*\{[^}]*background:\s*CanvasText\s*;/,
        'filled markers must survive the Canvas background collapse',
    );
    assert.match(
        block,
        /\.toast\.warning::before\s*\{[^}]*border-bottom-color:\s*CanvasText\s*;/,
        'the warning triangle edge must be pinned to a system colour',
    );
    assert.equal(block.includes('var(--'), false,
        'author colour tokens collapse in forced-colors and must not be relied on');
});

test('the fix does not opt out of forced colors or restyle the normal theme', () => {
    assert.equal(css.includes('forced-color-adjust'), false,
        'the palette override must stay in charge, not be opted out of');

    const baseInfo = css.indexOf('.toast.info::before {');
    const media = css.indexOf('@media (forced-colors: active)');
    assert.equal(media > baseInfo, true,
        'the forced-colors block must come after the marker rules it adjusts');

    assert.match(ruleFor(css, '.toast.success::before'),
        /background:\s*var\(--success\)\s*;/,
        'the normal-theme disc keeps its original token');
    assert.match(ruleFor(css, '.toast.warning::before'),
        /border-bottom:\s*9px solid var\(--warning\)\s*;/,
        'the normal-theme triangle keeps its original token');
});
