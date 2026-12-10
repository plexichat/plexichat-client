/**
 * Create-scheduled form-row layout guard.
 *
 * showCreateScheduledMessageForm() (src/js/features/scheduled.js) pairs the
 * Date/Time fields in `.form-row > .form-group.col` inside
 * #create-scheduled-form, but no committed rule styled that pair -- the
 * sibling create-invite, edit-profile and export-transcript modals each
 * scope their own `.form-row`, so this was the one remaining modal
 * form-row pair carrying .col intent with no layout, and the fields
 * stacked full-width at every width. The fix lays the pair out as a flex
 * row (like those modals), lets each column shrink below its intrinsic
 * date/time width (min-width: 0), and stacks below 480px so neither field
 * is squeezed past the dialog edge.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/bookmarks.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/scheduled.js');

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

test('create-scheduled form still pairs Date/Time in one form-row', () => {
    const formAt = js.indexOf("'create-scheduled-form'");
    assert.notEqual(formAt, -1, 'the create-scheduled form still exists');
    const form = js.slice(formAt, formAt + 3000);
    const rows = [...form.matchAll(/<div\b[^>]*\bclass="form-row"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g)];
    assert.equal(rows.length, 1, 'the Date/Time .form-row pair still exists in the form');
    assert.match(rows[0][1], /id="sched-msg-date"/, 'the Date field is in the row');
    assert.match(rows[0][1], /id="sched-msg-time"/, 'the Time field is in the row');
    assert.match(rows[0][1], /class="form-group col"/, 'both fields carry .col intent');
});

test('scheduled Date/Time pair shares one flex row inside the form', () => {
    const blocks = blocksFor('#create-scheduled-form .form-row');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the form-row must lay its columns out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*var\(--space-md\)\s*;/.test(b)),
        'the row gap must use the shared spacing token',
    );
});

test('each scheduled column can shrink below its intrinsic field width', () => {
    const blocks = blocksFor('#create-scheduled-form .form-row .col');
    assert.ok(blocks.some((b) => /\bflex:\s*1\b/.test(b)), 'each column shares the row width');
    assert.ok(
        blocks.some((b) => /\bmin-width:\s*0\b/.test(b)),
        'min-width: 0 lets a date/time field shrink below its intrinsic width at narrow widths',
    );
});

test('the scheduled pair stacks instead of squeezing at narrow widths', () => {
    const mediaAt = css.indexOf('@media (width <= 480px)');
    assert.notEqual(mediaAt, -1, 'a narrow-width media query scopes the stacked layout');
    const media = css.slice(mediaAt);
    assert.match(
        media,
        /#create-scheduled-form \.form-row\s*\{\s*flex-direction:\s*column\s*;/,
        'below 480px the scheduled pair must stack into one column',
    );
});
