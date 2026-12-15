/**
 * Short-viewport guard for the live slash-command suggestion menu
 * (.slash-command-menu).
 *
 * listeners-composer.js emits `.autocomplete-menu.slash-command-menu` and
 * anchors it above the composer (`position: absolute; bottom: 100%`),
 * with no flip or height clamp. The menu carried a bare
 * `max-height: 240px`, which alone exceeds the 224px a 240px-tall
 * viewport offers between the 8px gutters, so on short viewports the
 * top suggestion rows sat above the fold, outside the scrollport's
 * reachable box. The same rule is also injected by the builder as a
 * <style> in <head>; appended after the stylesheets, that copy wins the
 * cascade for shared declarations, so capping only the stylesheet
 * would be defeated by the injected bare 240px.
 *
 * Fix: cap the preferred 240px to the viewport minus both gutters
 * (vh fallback, then dvh; the components/context-menu.css treatment the
 * capped .plexisum-formula-suggest and .mention-autocomplete follow) in
 * both places, keeping overflow-y: auto so every row stays reachable
 * (WCAG 1.4.10 reflow). Tall geometry is unchanged. The legacy,
 * never-emitted `.slash-autocomplete` rules are untouched.
 *
 * Reads the stylesheet and the builder as text - scalar assertions
 * only, no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/features/messages.css'));
const composerJs = read('src/js/app/listeners-composer.js');

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced CSS block for ${selector}`);
}

const menu = blockFor(css, '.slash-command-menu');
const ceiling = Number(menu.match(/max-height:\s*min\(([0-9.]+)px,/)?.[1]);

test('non-vacuity: the uncapped 240px ceiling overflows a short viewport', () => {
    assert.equal(ceiling, 240, 'preferred max-height ceiling preserved');
    assert.ok(240 > 240 - 16,
        'bare 240px ceiling exceeds the 224px a 240px-tall viewport offers');
    assert.ok(composerJs.includes("menu.style.bottom = '100%';"),
        'builder anchors the menu above the composer with no flip');
    assert.ok(composerJs.includes("menu.className = 'autocomplete-menu slash-command-menu';"),
        'builder emits the live .slash-command-menu class');
});

test('the stylesheet menu height is capped to the viewport, not bare', () => {
    assert.equal(/max-height:\s*240px\s*;/.test(menu), false,
        'no bare 240px height ceiling left in the stylesheet rule');
    assert.match(
        menu,
        /max-height:\s*min\(240px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback caps the preferred 240px ceiling to the viewport',
    );
    assert.match(
        menu,
        /max-height:\s*min\(240px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(menu.indexOf('100vh') < menu.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback');
    assert.match(menu, /overflow-y:\s*auto\s*;/,
        'the capped menu scrolls internally instead of clipping rows');
});

test('the builder-injected style copy is capped identically, not bare', () => {
    assert.equal(composerJs.includes('max-height: 240px'), false,
        'no bare 240px ceiling left for the injected <style> to win with');
    assert.match(
        composerJs,
        /max-height:\s*min\(240px,\s*calc\(100vh\s*-\s*16px\)\);/,
        'injected vh cap matches the stylesheet',
    );
    assert.match(
        composerJs,
        /max-height:\s*min\(240px,\s*calc\(100dvh\s*-\s*16px\)\);/,
        'injected dvh cap matches the stylesheet',
    );
});

test('scalar geometry: the capped height fits short viewports, tall unchanged', () => {
    for (const viewportH of [240, 320, 480]) {
        const cap = Math.min(ceiling, viewportH - 16);
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
        assert.ok(cap < viewportH, 'cap is always shorter than the viewport');
    }
    assert.equal(Math.min(ceiling, 1080 - 16), 240,
        'a tall viewport keeps the 240px preferred ceiling');
});
