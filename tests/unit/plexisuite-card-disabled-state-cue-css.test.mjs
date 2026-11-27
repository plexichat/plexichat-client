/**
 * Scalar guard for the disabled-state visual cue on PlexiSuite launcher cards.
 *
 * Unavailable apps are rendered as real <button disabled> elements with
 * aria-disabled="true", but the base card rule supplies an explicit surface,
 * ink and `cursor: pointer`, and the combined hover rule lifts the card. With
 * no :disabled style the card looked enabled and clickable. launcher.css now
 * gives all three card flavours a token-backed muted surface, a dashed edge
 * and a not-allowed cursor, and neutralises the hover lift for :disabled.
 *
 * String/scalar assertions only — no DOM, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/launcher.css', import.meta.url), 'utf8');
const appCards = readFileSync(
    new URL('../../src/js/suite/home/app-cards.js', import.meta.url), 'utf8');
const homeView = readFileSync(
    new URL('../../src/js/suite/launcher/home-view.js', import.meta.url), 'utf8');
const vars = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Balanced declaration block for the first `{` at/after `needle`. */
function blockAfter(needle) {
    const at = plain.indexOf(needle);
    assert.notEqual(at, -1, `missing selector: ${needle}`);
    const open = plain.indexOf('{', at);
    assert.notEqual(open, -1, `no block after: ${needle}`);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block after ${needle}`);
}

test('committed code really renders disabled launcher cards (non-vacuity)', () => {
    assert.match(appCards, /card\.disabled\s*=\s*true/,
        'app cards are committed as disabled when unavailable');
    assert.match(appCards, /setAttribute\('aria-disabled',\s*'true'\)/,
        'app cards expose aria-disabled too');
    const sites = homeView.match(/card\.disabled\s*=\s*true/g) || [];
    assert.ok(sites.length >= 4,
        'recent/feed/jump cards render disabled in several committed paths');
});

test('all three launcher card flavours get a scoped :disabled rule', () => {
    for (const cls of ['plexisuite-app-card', 'plexisuite-recent-card', 'plexisuite-jump-card']) {
        assert.match(plain, new RegExp(`\\.${cls}:disabled\\b`),
            `${cls} must have a :disabled rule`);
    }
});

test('disabled cue is token-backed with a non-colour shape affordance', () => {
    const block = blockAfter('.plexisuite-app-card:disabled,');
    assert.match(block, /border-style:\s*dashed\s*;/, 'dashed edge is a non-colour cue');
    assert.match(block, /cursor:\s*not-allowed\s*;/, 'no clickable pointer on a disabled card');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'muted token surface');
    assert.match(block, /color:\s*var\(--text-secondary\)\s*;/, 'muted token ink');
    assert.match(block, /border-color:\s*var\(--border-strong\)\s*;/, 'token edge');
    assert.doesNotMatch(block, /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b|rgba?\(|oklch\(|\b(?:red|green|blue|white|black)\b/i,
        'the rule must not hard-code colours');
});

test('the hover lift is neutralised for disabled cards', () => {
    const hover = blockAfter('.plexisuite-app-card:disabled:hover,');
    assert.match(hover, /transform:\s*none\s*;/, 'no lift on a disabled card');
    assert.match(hover, /box-shadow:\s*none\s*;/, 'no elevation on a disabled card');
    const arrow = blockAfter('.plexisuite-app-card:disabled:hover .plexisuite-app-arrow');
    assert.match(arrow, /transform:\s*none\s*;/, 'hover arrow must not animate');
});

test('enabled cards keep their pointer cursor and hover affordance', () => {
    const base = blockAfter('.plexisuite-recent-card {');
    assert.match(base, /cursor:\s*pointer\s*;/, 'enabled cards stay clickable');
    assert.doesNotMatch(base, /border-style:\s*dashed\s*;/,
        'the dashed cue must be scoped to :disabled only');
    const enabledHover = blockAfter('.plexisuite-app-card:hover,');
    assert.match(enabledHover, /transform:\s*translateY\(-2px\)\s*;/,
        'enabled hover affordance is untouched');
});

test('referenced design tokens exist in the theme variables', () => {
    for (const token of ['--bg-tertiary', '--text-secondary', '--border-strong', '--text-muted']) {
        assert.match(vars, new RegExp(`${token}\\s*:`), `${token} is a real token`);
    }
});
