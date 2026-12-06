/**
 * Rate-limit countdown line - scalar CSS-text assertions only.
 *
 * showRateLimitModal() (src/js/ui/modal.js) emits a live "Try again in Ns"
 * label with class="rate-limit-countdown". That class had no CSS rule anywhere
 * in the committed tree, so the actionable wait-time value rendered as a plain
 * default paragraph, visually identical to the explanatory copy above it,
 * while the adjacent .rate-limit-details grid was token-styled. The fix adds a
 * token-backed status-line rule in modals-deferred.css: existing tokens only,
 * no new colours or magic values, no DOM construction / deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/components/modals-deferred.css', import.meta.url),
    'utf8',
);
const JS = readFileSync(
    new URL('../../src/js/ui/modal.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('the countdown label is emitted with its class (non-vacuity)', () => {
    assert.match(JS, /class="rate-limit-countdown" id="rate-limit-countdown"/,
        'the live wait-time label must carry the styled class');
});

test('countdown status line is token-backed', () => {
    const block = blockFor('.rate-limit-countdown');
    assert.match(block, /margin:\s*0 0 var\(--space-md\)\s*;/);
    assert.match(block, /color:\s*var\(--accent-ink,\s*var\(--text-primary\)\)\s*;/);
    assert.match(block, /font-size:\s*var\(--text-sm\)\s*;/);
    assert.match(block, /font-weight:\s*600\s*;/);
    assert.match(block, /font-variant-numeric:\s*tabular-nums\s*;/);
});

test('no literal colours introduced and sibling details styling unchanged', () => {
    assert.doesNotMatch(blockFor('.rate-limit-countdown'), /#[0-9a-fA-F]{3,8}\b|\brgba?\(/,
        'no hard-coded colour in the new rule');
    assert.match(blockFor('.rate-limit-details'), /display:\s*grid\s*;/,
        'the existing details grid rule is untouched');
    assert.match(blockFor('.rate-limit-details dt'), /font-weight:\s*600\s*;/,
        'existing token styling still present');
});
