/**
 * Regression: PlexiScript hover docs tooltip had no CSS rule at all.
 *
 * src/js/plexiscript/runpanel.js renderHoverCard() creates a div with
 *   tip.className = "plexiscript-hover-docs";
 * and appends it to <body>, setting only inline left/top. With no CSS the
 * position offsets are inert and the hover text falls into normal document
 * flow, running together with the surrounding body text. plexiscript.css now
 * anchors the card and gives it a token-backed floating surface.
 *
 * Scalar string / attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/runpanel.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in plexiscript.css`);
}

test('runpanel.js emits the plexiscript-hover-docs class', () => {
    assert.match(js, /tip\.className\s*=\s*"plexiscript-hover-docs"/);
    assert.match(js, /document\.body\.appendChild\(tip\)/);
});

test('plexiscript.css mounts a rule for the hover docs tooltip', () => {
    const rule = ruleFor('.plexiscript-hover-docs');
    assert.ok(rule.trim().length > 0, 'hover-docs rule body must be non-empty');
    assert.match(rule, /position:\s*fixed/, 'inline left/top only apply when the card is positioned');
    assert.match(rule, /z-index:\s*var\(--z-suite-menu\)/, 'card must layer above the IntelliSense popup');
    assert.match(rule, /pointer-events:\s*none/, 'tooltip must not eat pointer events');
});

test('hover docs tooltip uses existing token-backed surface and ink', () => {
    const rule = ruleFor('.plexiscript-hover-docs');
    assert.match(rule, /background:\s*var\(--bg-secondary\b/);
    assert.match(rule, /border:\s*1px solid var\(--border-strong\b/);
    assert.match(rule, /border-radius:\s*var\(--radius-sm\b/);
    assert.match(rule, /box-shadow:\s*var\(--shadow-lg\b/);
    assert.match(rule, /color:\s*var\(--text-primary\b/);
    assert.match(rule, /font-size:\s*var\(--text-xs\b/);
    assert.match(rule, /padding:\s*var\(--space-xs\) var\(--space-md\)/);
});
