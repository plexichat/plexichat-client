/**
 * The PlexiStash viewer stage's transform tween hard-coded 120ms, duplicating
 * the shared --dur-fast token. Reference the token instead: the duration lives
 * in one place, the 120ms timing is unchanged, and the reduced-motion guard
 * that cancels the transition on .plexistash-viewer-stage stays intact.
 *
 * Scalar stylesheet-text assertions only; no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/suite/plexistash.css', import.meta.url)),
    'utf8',
);
const VARS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url)),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in plexistash.css`);
    return match[2];
}

/** Bodies of every @media (prefers-reduced-motion: reduce) block. */
function reducedMotionBlocks(source) {
    const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
    const blocks = [];
    let match;
    while ((match = re.exec(source))) {
        const open = source.indexOf('{', match.index);
        assert.ok(open !== -1, 'expected an opening brace');
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { blocks.push(source.slice(open + 1, i)); break; }
            }
        }
    }
    return blocks;
}

test('the shared --dur-fast token still carries the original 120ms timing', () => {
    assert.match(VARS, /--dur-fast:\s*120ms\s*;/);
});

test('viewer stage uses the token and drops the bare duration literal', () => {
    const rule = ruleBody(CSS, '.plexistash-viewer-stage');
    assert.match(
        rule,
        /transition:\s*transform\s+var\(--dur-fast\)\s+ease-out\s*;/,
        'the transform tween must reference --dur-fast',
    );
    assert.doesNotMatch(rule, /\b120ms\b/, 'the duplicated hard-coded duration must be gone');
    assert.doesNotMatch(rule, /\b\d+(?:\.\d+)?(?:ms|s)\b/, 'no timing literal remains in the rule');
});

test('the reduced-motion guard still cancels the viewer-stage transition', () => {
    const guards = reducedMotionBlocks(CSS).filter((block) => block.includes('.plexistash-viewer-stage'));
    assert.equal(guards.length, 1, 'exactly one reduced-motion guard for the viewer stage');
    assert.match(guards[0], /\.plexistash-viewer-stage\s*\{[^}]*transition:\s*none\s*;/);
});
