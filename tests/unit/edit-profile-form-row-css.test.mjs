/**
 * Edit Profile modal form-row layout guard.
 *
 * showEditProfileModal() (src/js/features/profile.js) pairs Custom
 * Status/Status Emoji and Pronouns/Location in `.form-row > .form-group.col`
 * pairs inside #edit-profile-modal, but no committed rule styled those pairs
 * for this modal -- only the sibling create-invite and export-transcript
 * modals scope their own `.form-row`. The pairs therefore stacked
 * full-width at every width. The fix lays the pairs out as flex rows (like
 * those modals), lets each column shrink below its field min-content
 * (min-width: 0), and stacks below 480px so neither field is squeezed past
 * the modal edge.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/profile.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/profile.js');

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

test('edit-profile modal still pairs its fields in two form-rows', () => {
    const modalAt = js.indexOf("'edit-profile-modal'");
    assert.notEqual(modalAt, -1, 'the Edit Profile modal still exists');
    const modal = js.slice(modalAt, modalAt + 6000);
    const rows = [...modal.matchAll(/<div\b[^>]*\bclass="form-row"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g)];
    assert.equal(rows.length, 2, 'both .form-row pairs still exist in the modal');
    assert.match(rows[0][1], /id="profile-status"/, 'the Custom Status field is in the first row');
    assert.match(rows[0][1], /id="profile-status-emoji"/, 'the Status Emoji field is in the first row');
    assert.match(rows[1][1], /id="profile-pronouns"/, 'the Pronouns field is in the second row');
    assert.match(rows[1][1], /id="profile-location"/, 'the Location field is in the second row');
});

test('edit-profile pairs share one flex row inside the modal', () => {
    const blocks = blocksFor('#edit-profile-modal .form-row');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the form-rows must lay their columns out as flex rows',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the row gap must use the shared spacing token',
    );
});

test('each edit-profile column can shrink below its field min-content', () => {
    const blocks = blocksFor('#edit-profile-modal .form-row .col');
    assert.ok(blocks.some((b) => /\bflex:\s*1\b/.test(b)), 'each column shares the row width');
    assert.ok(
        blocks.some((b) => /\bmin-width:\s*0\b/.test(b)),
        'min-width: 0 lets a field shrink below its longest placeholder at narrow widths',
    );
});

test('the edit-profile pairs stack instead of squeezing at narrow widths', () => {
    const mediaAt = css.indexOf('@media (width <= 480px)');
    assert.notEqual(mediaAt, -1, 'a narrow-width media query scopes the stacked layout');
    const media = css.slice(mediaAt);
    assert.match(
        media,
        /#edit-profile-modal \.form-row\s*\{\s*flex-direction:\s*column\s*;/,
        'below 480px the edit-profile pairs must stack into one column',
    );
});
