/**
 * Server-controlled channel category names are user content rendered inside
 * `.channel-category` headers. The header's `text-transform: uppercase` used
 * to restyle the typed name (e.g. "General Chat" -> "GENERAL CHAT"), changing
 * the displayed text away from what was entered and breaking copy fidelity.
 * The name span now carries `channel-category-name` and resets the transform,
 * while the caps/heading treatment stays on the genuine UI labels.
 * String/scalar assertions only — no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const channelsJs = readFileSync(
    new URL('../../src/js/modules/servers/channels.js', import.meta.url),
    'utf8',
);
const serverListJs = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in stylesheet`);
    const open = at + selector.length + 1;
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

test('category header keeps the caps treatment for genuine UI labels', () => {
    const block = ruleFor(css, '.channel-category');
    assert.match(block, /text-transform:\s*uppercase\s*;/);
    assert.match(block, /letter-spacing:\s*var\(--tracking-caps\)\s*;/);
});

test('user-typed category name is exempt from the header transform', () => {
    const block = ruleFor(css, '.channel-category > span.channel-category-name');
    assert.match(block, /text-transform:\s*none\s*;/);
    assert.equal(/text-transform:\s*uppercase\s*;/.test(block), false);
    // The reset must be scoped to the user-content class, not to every span:
    // static labels ("Channels" row, friend sections) keep the caps look.
    assert.equal(ruleFor(css, '.channel-category > span').includes('text-transform'), false);
});

test('both category renderers tag the name span so the reset applies', () => {
    const tagged = '<span class="channel-category-name">${escapeHtml(category.name)}</span>';
    const untagged = '<span>${escapeHtml(category.name)}</span>';
    for (const [name, src] of [
        ['channels.js', channelsJs],
        ['server-list.js', serverListJs],
    ]) {
        assert.equal(src.includes(tagged), true, `${name} must tag the category-name span`);
        assert.equal(src.includes(untagged), false, `${name} still renders an untagged name`);
    }
});
