/**
 * Create Invite expiry-row layout guard.
 *
 * app.html pairs the "Expires After" and "Max Uses" selects in a
 * `.form-row > .form-group.col` pair inside #create-invite-modal, but no
 * committed rule styled that pair for this modal -- only the sibling
 * export-transcript modal scopes its own `.form-row` (features/messages.css).
 * The pair therefore stacked full-width at every width. The fix lays the
 * pair out as one flex row (like the export modal), lets each column shrink
 * below its select's longest option (min-width: 0), and stacks the pair at
 * narrow widths so neither select is squeezed past the modal edge.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/channels.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/app.html');

/** All declaration blocks for an exact standalone selector (comments stripped). */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = css.indexOf(marker, from)) !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('invite modal still pairs the expiry and max-uses selects in one form-row', () => {
    const modalAt = html.indexOf('id="create-invite-modal"');
    assert.notEqual(modalAt, -1, 'the Create Invite modal still exists');
    const modal = html.slice(modalAt);
    const row = /<div\b[^>]*\bclass="form-row"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/.exec(modal);
    assert.ok(row, 'the expiry/max-uses .form-row pair still exists in the modal');
    assert.match(row[1], /id="invite-max-age"/, 'the Expires After select is in the row');
    assert.match(row[1], /id="invite-max-uses"/, 'the Max Uses select is in the row');
});

test('expiry pair shares one flex row inside the invite modal', () => {
    const blocks = blocksFor('#create-invite-modal .form-row');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the form-row must lay its columns out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the row gap must use the shared spacing token',
    );
});

test('each expiry column can shrink below its select min-content', () => {
    const blocks = blocksFor('#create-invite-modal .form-row .col');
    assert.ok(blocks.some((b) => /\bflex:\s*1\b/.test(b)), 'each column shares the row width');
    assert.ok(
        blocks.some((b) => /\bmin-width:\s*0\b/.test(b)),
        'min-width: 0 lets a select shrink below its longest option at narrow widths',
    );
});

test('the expiry pair stacks instead of squeezing at narrow widths', () => {
    const mediaAt = css.indexOf('@media (width <= 480px)');
    assert.notEqual(mediaAt, -1, 'a narrow-width media query scopes the stacked layout');
    const media = css.slice(mediaAt);
    assert.match(
        media,
        /#create-invite-modal \.form-row\s*\{\s*flex-direction:\s*column\s*;/,
        'below 480px the expiry pair must stack into one column',
    );
});
