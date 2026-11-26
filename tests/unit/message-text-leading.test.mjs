/**
 * Multiline message body copy must use the design system's body line-height
 * token (--leading-normal) rather than a hardcoded magic number. The token
 * scale documents "Body copy rests at --leading-normal"; the message body had
 * a hardcoded 1.4 (--leading-snug), which is too tight for wrapped paragraphs.
 *
 * String/scalar assertions only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude. */
function ruleFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in messages.css`);
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    return css.slice(open + 1);
}

test('message body uses the body-copy line-height token', () => {
    const body = ruleFor(source, '.message-text');
    assert.match(
        body,
        /line-height:\s*var\(--leading-normal\)\s*;/,
        '.message-text must use var(--leading-normal) for readable multiline copy',
    );
    assert.doesNotMatch(
        body,
        /line-height:\s*1\.4\s*;/,
        '.message-text must not hardcode the tight snug leading value',
    );
    assert.match(
        tokens,
        /--leading-normal:\s*1\.5\s*;/,
        '--leading-normal must be an existing design token (1.5), not a new value',
    );
});
