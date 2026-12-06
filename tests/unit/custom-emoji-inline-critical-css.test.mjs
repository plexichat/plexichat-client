/**
 * Inline custom emoji must be sized by the critical (main) stylesheet.
 *
 * Message-parser renders inline custom emoji as
 * `<img class="custom-emoji inline">`, but the sizing for that class lived
 * only in components/emoji-picker.css. entry-main.css keeps that file in
 * the deferred bundle (src/js/css-deferred.js fetches it at idle,
 * requestIdleCallback with a 1500ms timeout), so on first paint the img
 * fell back to base/reset.css `display: block; max-width: 100%` at its
 * intrinsic size: oversized, block-level, then snapping to 1.5em inline
 * when the deferred sheet landed -- a layout shift on every
 * emoji-bearing message. Reaction chips were unaffected only because
 * `.reaction-emoji img` (16px) is already in features/messages.css.
 *
 * The geometry now also lives, self-contained, in features/messages.css
 * (imported by entry-main.css); emoji-picker.css keeps its copy for the
 * picker/other deferred contexts. The two must stay in sync.
 *
 * Reads stylesheets directly -- scalar/attribute assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const messagesCss = strip(fs.readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
));
const pickerCss = strip(fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
));
const entryMain = fs.readFileSync(
    new URL('../../src/css/entry-main.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector. */
function blockFor(css, selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

function decl(block, prop) {
    const m = block.match(new RegExp(`${prop}:\\s*([^;]+);`));
    assert.ok(m, `expected a \`${prop}: ...;\` declaration`);
    return m[1].trim();
}

test('non-vacuity: messages.css is on the critical path, the picker is not', () => {
    assert.match(
        entryMain,
        /@import\s+['"]\.\/features\/messages\.css['"]/,
        'entry-main.css still imports features/messages.css',
    );
    assert.doesNotMatch(
        entryMain,
        /@import[^;]*components\/emoji-picker\.css/,
        'emoji-picker.css stays deferred; the fix must not just import it eagerly',
    );
    // The bug premise: before the deferred sheet loads, the deferred
    // inline rule is the only other copy, and its base declarations live
    // on the separate `.custom-emoji` selector the inline img also gets.
    assert.match(
        blockFor(pickerCss, '.custom-emoji.inline'),
        /width:\s*1\.5em\s*;/,
        'deferred copy still carries the inline sizing for deferred contexts',
    );
    assert.match(
        blockFor(pickerCss, '.custom-emoji'),
        /vertical-align:\s*middle\s*;/,
        'deferred base carries the middle alignment the inline img relied on',
    );
});

test('inline custom emoji is capped and inline from first paint', () => {
    const inline = blockFor(messagesCss, '.custom-emoji.inline');
    assert.match(inline, /display:\s*inline-block\s*;/,
        'overrides the reset `img { display: block }` before deferred CSS loads');
    assert.match(inline, /width:\s*1\.5em\s*;/,
        'width scales with the surrounding text instead of the intrinsic size');
    assert.match(inline, /height:\s*1\.5em\s*;/);
    assert.match(inline, /object-fit:\s*contain\s*;/);
    assert.match(inline, /margin:\s*-0\.15em\s+0\.05em\s*;/,
        'keeps the established negative-margin line-height compensation');
});

test('inline custom emoji baseline alignment does not depend on deferred CSS', () => {
    const inline = blockFor(messagesCss, '.custom-emoji.inline');
    assert.match(
        inline,
        /vertical-align:\s*middle\s*;/,
        'middle alignment is spelled out in the main bundle, not inherited from the deferred `.custom-emoji` base rule',
    );
});

test('main-bundle inline geometry stays in sync with the deferred copy', () => {
    const main = blockFor(messagesCss, '.custom-emoji.inline');
    const deferred = blockFor(pickerCss, '.custom-emoji.inline');
    for (const prop of ['width', 'height', 'margin']) {
        assert.equal(
            decl(main, prop),
            decl(deferred, prop),
            `${prop} must match between messages.css and emoji-picker.css`,
        );
    }
});

test('reaction chips keep their existing main-bundle 16px cap', () => {
    assert.match(
        blockFor(messagesCss, '.reaction-emoji img'),
        /width:\s*16px\s*;/,
        'reactions were already capped on the critical path and stay so',
    );
});
