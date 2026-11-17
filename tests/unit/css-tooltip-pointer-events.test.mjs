/**
 * Informational tooltips are hover-triggered overlays that float above the
 * controls around them. They must be pointer-transparent so they can never
 * swallow a click aimed at the UI underneath (a clickjacking-prone overlay).
 *
 * The canonical `.tooltip` component already declares `pointer-events: none`,
 * but the ad-hoc help tooltip in settings.css originally did not: its
 * `::after` was positioned above an 18px help icon with `z-index: 100`, so a
 * click on a nearby settings control could land on the tooltip instead.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Declaration block for an exact selector prelude. */
function ruleFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in settings.css`);
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

test('settings help tooltip cannot capture pointer events', () => {
    const body = ruleFor(source, '.setting-tooltip:hover::after');
    assert.match(body, /content:\s*attr\(title\)/);
    assert.match(
        body,
        /pointer-events:\s*none\s*;/,
        '.setting-tooltip:hover::after must declare "pointer-events: none"',
    );
});
