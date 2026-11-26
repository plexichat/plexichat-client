// The settings help affordance was a <p class="setting-tooltip" title="...">:
// CSS revealed `content: attr(title)` on :hover only, and the element was not
// in the tab order, so keyboard users had no way to reach the explanation.
// Assertions are string/attribute checks only — no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** Declaration block for the first occurrence of an exact selector prelude. */
function ruleFor(source, selector) {
    const at = source.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in settings.css`);
    const open = source.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced block for ${selector}`);
}

test('settings help tooltip shows its title on keyboard focus as well as hover', () => {
    const hover = ruleFor(css, '.setting-tooltip:hover::after');
    const focus = ruleFor(css, '.setting-tooltip:focus-visible::after');
    assert.match(hover, /content:\s*attr\(title\)/);
    assert.match(focus, /content:\s*attr\(title\)/, 'focus-visible mirrors the hover tooltip content');
    assert.match(hover, /pointer-events:\s*none\s*;/);
    assert.match(focus, /pointer-events:\s*none\s*;/, 'focus tooltip is pointer-transparent too');
});

test('settings help tooltip trigger is in the tab order', () => {
    const match = html.match(/<p class="setting-tooltip"[^>]*>/);
    assert.ok(match, 'help tooltip markup found');
    assert.match(match[0], /tabindex="0"/, 'help tooltip is keyboard reachable');
    assert.match(match[0], /title="[^"]+"/, 'help tooltip still carries its description');
});
