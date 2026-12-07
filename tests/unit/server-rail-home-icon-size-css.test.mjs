/**
 * Home rail glyph sizing - scalar CSS-text assertions only.
 *
 * renderServerList() (src/js/modules/servers/parts/server-list.js and
 * src/js/modules/servers/server-ui.js) emits the `home` modifier on the server
 * rail tile. The tile's mark is a Phosphor <i class="ph ph-house"> glyph, while
 * sidebar.css only sized `.server-item svg` (24px). No CSS rule anywhere in the
 * committed tree matched `.home`, so the house fell back to the tile's body-text
 * metrics (--text-lg = 18px) and rendered smaller than every other rail icon.
 * sidebar.css now gives the Home glyph the shared 24px icon scale via an
 * existing type token. Scalar / attribute assertions only - no happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/sidebar.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const serverListJs = read('../../src/js/modules/servers/parts/server-list.js');
const serverUiJs = read('../../src/js/modules/servers/server-ui.js');
const appHtml = read('../../src/app.html');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('sidebar JS emits the home modifier (non-vacuity)', () => {
    assert.match(
        serverListJs,
        /homeItem\.className = ['"]server-item home['"]/,
        'server-list.js must emit the home tile',
    );
    assert.match(
        serverUiJs,
        /homeItem\.className = ['"]server-item home['"]/,
        'server-ui.js must emit the home tile',
    );
    assert.match(appHtml, /class="server-item home active"/, 'retained tile must exist');
});

test('committed CSS now has a rule for the emitted home class', () => {
    assert.doesNotThrow(
        () => blockFor('.server-item.home i.ph'),
        '.server-item.home i.ph must have a rule',
    );
});

test('home glyph uses the same 24px icon scale as the SVG rail icons', () => {
    const rule = blockFor('.server-item.home i.ph');
    assert.match(rule, /font-size:\s*var\(--text-2xl\)\s*;/, 'icon scale via type token');
    assert.match(rule, /line-height:\s*1\s*;/, 'single tight line box, no body-text leading');
});

test('fix uses tokens only, no hard-coded colours', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor('.server-item.home i.ph'), noHex);
});

test('referenced token exists and the base tile still uses 18px body-text metrics', () => {
    assert.match(variables, /--text-2xl:/, '24px icon token must be defined');
    assert.match(variables, /--text-lg:\s*1\.125rem/, '18px base tile font size stays intact');
});

test('existing server-rail icon sizing and home markup remain intact', () => {
    assert.match(blockFor('.server-item svg'), /width:\s*24px\s*;/, 'SVG icons keep 24px');
    assert.match(blockFor('.server-item svg'), /height:\s*24px\s*;/, 'SVG icons keep 24px');
    assert.match(appHtml, /<i class="ph ph-house"><\/i>/, 'home glyph is a Phosphor <i>');
});
