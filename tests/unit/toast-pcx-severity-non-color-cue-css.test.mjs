/**
 * WCAG 1.4.1 (Use of Color) regression for manager / toast-center toasts.
 *
 * ui/toast-manager.js and ui/toast-center.js emit
 * `toast pcx-toast pcx-toast--<type>`, so the one-shot `.toast.<type>`
 * shape markers in toast.css do not apply to them. Their severity was
 * carried only by colour: the `border-left` accent for warning/info and
 * the progress-bar fill for success/error. The message is an arbitrary
 * caller-supplied text node, so in greyscale (or for a colour-blind
 * user) a success toast and an error toast looked identical.
 *
 * The fix adds an absolutely positioned shape marker per type - disc /
 * square / triangle / diamond - so the `.pcx-toast` flex column gains no
 * extra row. Colour tokens and the existing accents are untouched.
 *
 * Reads stylesheet text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/toast.css', import.meta.url),
    'utf8',
);

/** Concatenated declaration bodies of every flat rule whose prelude lists
 * `selector` as an exact comma-separated item. */
function blocksFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = [];
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = rule.exec(plain))) {
        const prelude = match[1];
        if (prelude.split(',').some((part) => part.trim() === selector)) {
            blocks.push(match[2]);
        }
    }
    return blocks.join('\n');
}

const TYPES = ['success', 'error', 'warning', 'info'];

test('every pcx toast type has a shape marker layer', () => {
    for (const type of TYPES) {
        const body = blocksFor(`.toast.pcx-toast--${type}::before`);
        assert.notEqual(body, '', `.pcx-toast--${type} has no ::before marker`);
        assert.match(body, /content:\s*''\s*;/);
        assert.match(body, /position:\s*absolute\s*;/,
            'the marker must be out of flow: .pcx-toast is a flex column and an '
            + 'in-flow ::before would become a stray row above the message');
        assert.match(body, /(width|border-left):\s*(8px|5px)/);
    }
});

test('each severity has a distinct non-colour shape', () => {
    assert.match(blocksFor('.toast.pcx-toast--success::before'),
        /border-radius:\s*(var\(--radius-full[^)]*\)|50%)/,
        'success needs a disc');

    const error = blocksFor('.toast.pcx-toast--error::before');
    assert.match(error, /background:\s*var\(--error\)/);
    assert.doesNotMatch(error, /border-radius/,
        'error must stay a hard-edged square to differ from the success disc');

    const warning = blocksFor('.toast.pcx-toast--warning::before');
    assert.match(warning, /border-bottom:\s*9px solid var\(--warning\)/);
    assert.match(warning, /border-left:\s*5px solid transparent/,
        'warning needs a triangle, not a filled block');

    assert.match(blocksFor('.toast.pcx-toast--info::before'),
        /transform:[^;]*rotate\(45deg\)/,
        'info needs a diamond');
});

test('the marker is scoped away from one-shot toasts', () => {
    // The one-shot `.toast.<type>` markers stay as authored; the base
    // `.toast::before` must never be defined (it would become a stray row).
    assert.equal(css.includes('.toast::before'), false);
    assert.match(blocksFor('.toast.success::before'), /border-radius:\s*var\(--radius-full\)/);
});

test('forced-colors repaints the pcx markers with system colours', () => {
    const start = css.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block in toast.css');
    const block = css.slice(start);
    assert.match(block, /\.toast\.pcx-toast--success::before[\s\S]*?background:\s*CanvasText/,
        'author backgrounds collapse in forced-colors; the marker shapes must be repainted');
    assert.match(block, /\.toast\.pcx-toast--warning::before[\s\S]*?border-bottom-color:\s*CanvasText/,
        'the warning triangle is drawn with borders and needs its edge repainted');
});
