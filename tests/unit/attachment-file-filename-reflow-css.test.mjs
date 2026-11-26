/**
 * WCAG 1.4.10 reflow guard for the generic "other file" message attachment.
 *
 * The fallback branch of renderAttachment() (any extension outside the
 * image/video/audio/text/pdf lists, e.g. .docx, .zip, .bin) renders the
 * user-supplied filename as a bare <span> inside an inline
 * `<a class="attachment-download">`, NOT in `.attachment-name`. None of
 * `.attachment-file`, `.attachment-download` or `.attachment-meta` had a CSS
 * rule, so that inline row kept the min-content width of a long unbroken
 * filename and its tail was clipped by the `.attachment` card on a ~320px
 * screen. Scalar CSS-contract assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS_PATH = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(CSS_PATH, 'utf8');

/** Declaration block for an exact selector (comments + whitespace normalised). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

const link = () => blockFor('.attachment-file .attachment-download');
const name = () => blockFor('.attachment-file .attachment-download > span');
const icon = () => blockFor('.attachment-file .attachment-download > svg');
const meta = () => blockFor('.attachment-file .attachment-download .attachment-meta');

test('generic file attachment row can shrink inside the clipped card', () => {
    const card = blockFor('.attachment');
    assert.match(card, /overflow:\s*hidden\b/, 'card must keep clipping its contents');
    assert.match(card, /max-width:\s*400px\b/, 'desktop card cap must stay');

    const body = link();
    assert.match(body, /display:\s*flex\b/, 'the download link must be a flex row');
    assert.match(body, /align-items:\s*center\b/, 'icon, filename and size hint must stay vertically centered');
    assert.match(body, /min-width:\s*0\b/, 'the row must shrink below its min-content width');
});

test('bare filename span ellipsizes instead of overflowing the card', () => {
    const body = name();
    for (const decl of ['min-width: 0', 'white-space: nowrap', 'overflow: hidden', 'text-overflow: ellipsis']) {
        assert.match(
            body,
            new RegExp(decl.replace(': ', ':\\s*')),
            `filename span must declare \`${decl}\``,
        );
    }
});

test('icon and size hint keep their intrinsic size while the name shrinks', () => {
    for (const [label, body] of [['icon', icon()], ['size hint', meta()]]) {
        assert.match(
            body,
            /flex-shrink:\s*0\b/,
            `the ${label} must not shrink away when the filename ellipsizes`,
        );
    }
});
