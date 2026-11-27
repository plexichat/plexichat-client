/**
 * Server bot-list active-status badge regression.
 *
 * renderServerBotsList() emits `<span class="bot-status status-active">` for
 * enabled bots and `status-disabled` for disabled ones. badges.css styled
 * `.status-disabled` but had no `.status-active` rule, so the active label
 * fell back to body ink and ran together with the bot name. This guard keeps
 * the rule present and on existing design tokens.
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const badgesCss = readFileSync(new URL('../../src/css/components/badges.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const botsJs = readFileSync(new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url), 'utf8');

function ruleBlock(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.ok(close > open, `unbalanced CSS rule: ${selector}`);
    return plain.slice(open + 1, close);
}

test('server bot list emits status-active alongside status-disabled', () => {
    assert.match(botsJs, /disabled\s*\?\s*'status-disabled'\s*:\s*'status-active'/);
    assert.match(botsJs, /class="bot-status '\s*\+\s*statusClass/);
});

test('badges.css defines .status-active with design tokens', () => {
    const block = ruleBlock(badgesCss, '.status-active');
    assert.match(block, /color:\s*var\(--success\)\s*;/);
    assert.match(block, /font-weight:\s*500\s*;/);
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgb\(/);
});

test('status-active reads like the other enabled-status badge', () => {
    assert.match(ruleBlock(badgesCss, '.status-enabled'), /color:\s*var\(--success\)\s*;/);
    assert.match(ruleBlock(badgesCss, '.status-disabled'), /color:\s*var\(--text-secondary\)\s*;/);
    assert.match(ruleBlock(badgesCss, '.status-active'), /color:\s*var\(--success\)\s*;/);
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--success', '--text-secondary']) {
        assert.match(variablesCss, new RegExp(`${token}:`));
    }
});
