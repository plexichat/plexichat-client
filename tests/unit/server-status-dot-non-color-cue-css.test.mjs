/**
 * WCAG 1.4.1 (Use of Color) regression for the inline server-reachability dot.
 *
 * `.server-status-dot` beside the Server field encoded its settled result only
 * as green (`ok`) vs red (`err`) fill on otherwise identical 8px discs; the
 * `title` tooltip is hover-only and empty for many `ok` results. A colour-blind
 * or greyscale user could not tell "reachable" from "unreachable". The fix adds
 * surface-coloured cut-out shapes per settled state (mirroring presence dots)
 * while leaving the colour tokens intact.
 *
 * Scalar/boolean stylesheet-text assertions only - no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector (brace-balanced, grouped-safe). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) return css.slice(open + 1, i);
            }
        }
        throw new Error(`unbalanced block for ${selector}`);
    }
    throw new Error(`${selector} not found in inputs.css`);
}

test('settled states keep their original colour tokens (no restyle)', () => {
    assert.equal(ruleBody('.server-status-dot.ok').includes('var(--success'), true);
    assert.equal(ruleBody('.server-status-dot.err').includes('var(--error'), true);
});

test('dot anchors a cut-out layer, neutral keeps its plain fill', () => {
    assert.equal(ruleBody('.server-status-dot').includes('position: relative;'), true);
    assert.equal(ruleBody('.server-status-dot').includes('background: var(--text-muted'), true);
    assert.equal(css.includes('.server-status-dot::after'), false);
});

test('ok and err share a surface-coloured cut-out layer', () => {
    const grouped = ruleBody('.server-status-dot.ok::after, .server-status-dot.err::after');
    assert.equal(grouped.includes("content: '';"), true);
    assert.equal(grouped.includes('position: absolute;'), true);
    assert.equal(grouped.includes('background: var(--bg-primary)'), true);
});

test('ok adds a centre notch, err adds a bar - distinct silhouettes', () => {
    const ok = ruleBody('.server-status-dot.ok::after');
    assert.equal(ok.includes('inset: 2px;'), true, 'ok needs a centre notch over the green fill');
    assert.equal(ok.includes('border-radius: 50%;'), true);

    const err = ruleBody('.server-status-dot.err::after');
    assert.equal(err.includes('inset: 3px 0;'), true, 'err needs a bar across the red fill');
    assert.equal(err.includes('border-radius: 0;'), true);
});

test('checking keeps its pulse and carries no cut-out', () => {
    assert.equal(ruleBody('.server-status-dot.checking').includes('animation: pulse-dot'), true);
    assert.equal(css.includes('.server-status-dot.checking::after'), false);
});
