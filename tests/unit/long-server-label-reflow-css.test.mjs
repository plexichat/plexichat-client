/**
 * Hostile long-content reflow guards (WCAG 1.4.10) for two chat surfaces that
 * render server-supplied labels:
 *
 *   - `.message-system-text` is a flex item of the inline-flex
 *     `.message-system-inner` and paints backend event text such as
 *     `Group "<name>" created`. `overflow-wrap: break-word` alone does not
 *     shrink a flex item's min-content contribution, so one unbroken 500-char
 *     group/channel name kept the row at the token's full width and painted it
 *     past the message column.
 *   - `.members-header h3` paints role-group headers as
 *     `"<role name> - <count>"`. A role name is server-controlled and can be
 *     one unbroken token; with no wrap rule it ran past the fixed-width
 *     members sidebar.
 *
 * Both rules must keep a zero floor / a wrap opportunity that actually shrinks
 * min-content. String/scalar assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MESSAGES_CSS = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const SIDEBAR_CSS = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const RENDERER_JS = readFileSync(
    new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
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

test('system-event text can shrink and wrap inside its bounded flex row', () => {
    const row = ruleFor(MESSAGES_CSS, '.message-system-inner');
    assert.match(row, /display:\s*inline-flex\b/, 'the event text is a flex item');
    assert.match(row, /max-width:\s*min\(100%,\s*640px\)/, 'the row is width-bounded');

    const text = ruleFor(MESSAGES_CSS, '.message-system-text');
    assert.match(text, /min-width:\s*0\b/, 'drop the automatic min-content floor');
    assert.match(
        text,
        /overflow-wrap:\s*anywhere\b/,
        'anywhere (not break-word) shrinks min-content so the token can wrap',
    );
    assert.doesNotMatch(text, /white-space:\s*nowrap\b/, 'the event text must wrap');

    // Non-vacuity: the rule guards markup the renderer really emits.
    assert.match(RENDERER_JS, /<span class="message-system-text">/);
});

test('member role-group headers wrap instead of widening the sidebar', () => {
    const sidebar = ruleFor(SIDEBAR_CSS, '.members-sidebar');
    assert.match(sidebar, /width:\s*var\(--members-sidebar-width\)/, 'fixed-width column');
    assert.match(sidebar, /overflow-y:\s*auto\b/, 'overflowing labels become horizontal scroll');

    const header = ruleFor(SIDEBAR_CSS, '.members-header h3');
    assert.match(
        header,
        /overflow-wrap:\s*anywhere\b/,
        'an unbroken role name needs a min-content-shrinking wrap opportunity',
    );
    assert.doesNotMatch(header, /white-space:\s*nowrap\b/, 'group headers must wrap');
});
