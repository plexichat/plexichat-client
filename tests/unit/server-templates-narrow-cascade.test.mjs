/**
 * WCAG 1.4.10 reflow cascade guard for deferred-loaded component grids.
 *
 * entry-main.css is the render-blocking stylesheet and entry-deferred.css is
 * fetched at idle time afterwards (js/css-deferred.js), so a deferred
 * component's base grid rule always comes later in the cascade than an
 * equal-specificity override written in utilities/responsive.css. The
 * create-server template picker proved it: responsive.css stacks
 * `.server-templates` into one column below 768px, but modals-deferred.css
 * declares the base `repeat(3, 1fr)` grid and wins, so at the 320px CSS width
 * produced by 400% zoom the picker stayed three columns wide (Chromium:
 * scrollWidth 301 vs 230 clientWidth) and the last tile was clipped by the
 * modal's paint containment.
 *
 * This test models that load order and the 768px media query instead of
 * trusting that a rule merely exists somewhere: for a 320px viewport the
 * winning `grid-template-columns` declaration must be the single-column one,
 * and it must come from the deferred bundle that owns the component.
 *
 * Reads stylesheets directly - string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Flatten a stylesheet into ordered rules tagged with the enclosing media
 * prelude. Only top-level rules and one level of @media are modelled; other
 * at-rules (keyframes, font-face, supports) cannot carry the override and are
 * skipped whole.
 */
function flatten(css, origin, rules = [], media = null) {
    let rest = css;
    while (rest.trim()) {
        const open = rest.indexOf('{');
        if (open === -1) break;
        const prelude = rest.slice(0, open).trim().replace(/\s+/g, ' ');
        let depth = 0;
        let end = -1;
        for (let i = open; i < rest.length; i++) {
            if (rest[i] === '{') depth++;
            else if (rest[i] === '}') {
                depth--;
                if (depth === 0) {
                    end = i;
                    break;
                }
            }
        }
        assert.notEqual(end, -1, `unbalanced block after: ${prelude}`);
        const body = rest.slice(open + 1, end);
        if (prelude.startsWith('@media')) {
            flatten(body, origin, rules, prelude);
        } else if (!prelude.startsWith('@')) {
            rules.push({
                origin,
                media,
                selectors: prelude.split(',').map((selector) => selector.trim()),
                body,
            });
        }
        rest = rest.slice(end + 1);
    }
    return rules;
}

/** Declarations of a rule body as [property, value] pairs. */
function declarations(body) {
    return body
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const colon = part.indexOf(':');
            return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
        });
}

/** True when a media prelude constrains width to at most `viewport` px. */
function mediaApplies(media, viewport) {
    if (!media) return true;
    const max = media.match(/width\s*<=\s*(\d+)px/);
    if (max) return viewport <= Number(max[1]);
    const min = media.match(/width\s*>=\s*(\d+)px/);
    if (min) return viewport >= Number(min[1]);
    return true;
}

const responsive = load('utilities/responsive.css');
const deferred = load('components/modals-deferred.css');

// Document order of the two bundles: the blocking main entry first, the
// idle-loaded deferred entry afterwards (js/css-deferred.js).
const rules = [
    ...flatten(responsive, 'entry-main'),
    ...flatten(deferred, 'entry-deferred'),
];

function winningGrid(viewport) {
    let winner = null;
    for (const rule of rules) {
        if (!rule.selectors.includes('.server-templates')) continue;
        if (!mediaApplies(rule.media, viewport)) continue;
        for (const [property, value] of declarations(rule.body)) {
            if (property === 'grid-template-columns') {
                winner = { ...rule, value };
            }
        }
    }
    return winner;
}

test('at 320px (400% zoom) the template picker wins as one column', () => {
    const winner = winningGrid(320);
    assert.ok(winner, 'no grid-template-columns declaration for .server-templates');
    assert.equal(
        winner.value,
        '1fr',
        `the 320px viewport must reflow to one column, got "${winner.value}" from ${winner.origin}${winner.media ? ` (${winner.media})` : ''}`,
    );
});

test('at 640px (200% zoom) the template picker wins as one column', () => {
    const winner = winningGrid(640);
    assert.ok(winner);
    assert.equal(winner.value, '1fr');
});

test('the narrow override lives with the component in the deferred bundle', () => {
    const winner = winningGrid(320);
    assert.ok(winner);
    assert.equal(winner.origin, 'entry-deferred');
    assert.match(winner.media || '', /width\s*<=\s*768px/);
});

test('the desktop three-column grid is unchanged at 1280px', () => {
    const winner = winningGrid(1280);
    assert.ok(winner);
    assert.equal(winner.value, 'repeat(3, 1fr)');
});
