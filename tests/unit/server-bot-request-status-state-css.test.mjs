/**
 * Server bot-request status state regression.
 *
 * renderBotRequests() in src/js/modules/servers/parts/server-extras.js emits a
 * bare `<span class="request-status">` for the request's approval state
 * (pending / approved / denied) inside each `.bot-request-item`. That class had
 * no CSS rule anywhere in the committed cascade, so the state read as ordinary
 * body text beside the request reason. This guard keeps a themed, token-backed
 * rule present in servers.css.
 *
 * Scalar/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const serversCss = readFileSync(new URL('../../src/css/features/servers.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const extrasJs = readFileSync(new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url), 'utf8');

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

test('bot request list emits a request-status state span', () => {
    assert.match(extrasJs, /class="bot-request-item"/, 'request row is emitted');
    assert.match(extrasJs, /<span class="request-status">/, 'status state span is emitted');
    assert.match(extrasJs, /escapeHtml\(req\.status \|\| 'pending'\)/, 'status copy is emitted from state');
});

test('servers.css defines .request-status with design tokens', () => {
    const block = ruleBlock(serversCss, '.request-status');
    assert.match(block, /display:\s*inline-block\s*;/, 'empty-free inline box');
    assert.match(block, /padding:\s*2px 8px\s*;/, 'token-spaced pill padding');
    assert.match(block, /border-radius:\s*var\(--radius-sm\)\s*;/, 'themed radius');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'themed pill surface');
    assert.match(block, /color:\s*var\(--text-secondary\)\s*;/, 'themed status ink');
    assert.match(block, /font-size:\s*var\(--text-xs\)\s*;/, 'token-sized text');
    assert.match(block, /line-height:\s*var\(--leading-tight\)\s*;/, 'token leading');
    assert.match(block, /white-space:\s*nowrap\s*;/, 'single-line status');
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no hardcoded colour');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--radius-sm', '--bg-tertiary', '--text-secondary', '--text-xs', '--leading-tight']) {
        assert.match(variablesCss, new RegExp(`${token}:`), `${token} is defined`);
    }
});
