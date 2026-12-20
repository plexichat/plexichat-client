/**
 * Sidebar RTL guard.
 *
 * The sidebar stylesheet carries several direction-bearing inline-axis edges:
 * rail dividers were drawn with physical `border-right`/`border-left`, the
 * collapse tab was pinned with `left` and rounded on physical corners, the
 * voice-participant popover opened with `left: 100%`, the unread/activity
 * dots and the speaking badge were pinned with `right`, and the server
 * settings tab aligned its text with `text-align: left`.
 *
 * Those edges are the leading/trailing edge only while the direction is LTR:
 * under `dir=rtl` the sidebar sits on the right, so a physical right border
 * lands inside the rail instead of between the rail and the content, the
 * collapse tab detaches from the sidebar, the popover opens off-screen, and
 * the dots/badge sit on the wrong corner. Logical properties
 * (`border-inline-*`, `inset-inline-*`, `margin-inline-start`,
 * `text-align: start`, logical corner radii) resolve to the identical
 * declarations in LTR and follow the writing direction when it flips, so this
 * is a no-op for the current LTR-only UI and correct once a direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Declaration block for an exact selector prelude. The prelude must start a
 * rule (line start), so `.channel-item` does not match the tail of
 * `.channel-sidebar.compact .channel-item`.
 */
function blockFor(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)[ \\t]*${escaped}[ \\t]*\\{`).exec(css);
    assert.notEqual(match, null, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', match.index);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('server rail activity dot pins to the inline end', () => {
    const block = blockFor(source, '.server-item .activity-dot');
    assert.match(
        block,
        /inset-inline-end:\s*4px\s*;/,
        'the unread corner marker must follow the icon corner in RTL',
    );
    assert.doesNotMatch(block, /(?:^|[;\s])right\s*:/);
});

test('channel rail divider sits on the inline end', () => {
    const block = blockFor(source, '.channel-sidebar');
    assert.match(block, /border-inline-end:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-right\s*:/);
});

test('collapse tab attaches to the inline-start edge of the rail', () => {
    const block = blockFor(source, '.sidebar-toggle-btn');
    assert.match(block, /inset-inline-start:\s*312px\s*;/);
    assert.match(block, /border-inline-start:\s*none\s*;/);
    assert.match(
        block,
        /transition:\s*inset-inline-start 0\.3s ease/,
        'the slide must animate the same logical edge it is pinned to',
    );

    // Rounded corners belong to the edge facing away from the rail
    // (inline-end); the attached inline-start corners stay square.
    assert.match(block, /border-start-start-radius:\s*0\s*;/);
    assert.match(block, /border-start-end-radius:\s*8px\s*;/);
    assert.match(block, /border-end-end-radius:\s*8px\s*;/);
    assert.match(block, /border-end-start-radius:\s*0\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])(?:left|border-left|border-radius)\s*:/);

    const collapsed = blockFor(source, '.sidebar-toggle-btn.collapsed');
    assert.match(collapsed, /inset-inline-start:\s*132px\s*;/);
    assert.doesNotMatch(collapsed, /(?:^|[;\s])left\s*:/);
});

test('voice participant popover opens toward the inline end', () => {
    const block = blockFor(source, '.voice-channel-participants');
    assert.match(block, /inset-inline-start:\s*100%\s*;/);
    assert.match(block, /margin-inline-start:\s*8px\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])(?:left|margin-left)\s*:/);
});

test('speaking badge pins to the inline end of the avatar', () => {
    const block = blockFor(
        source,
        '.voice-channel-participant.speaking .voice-channel-participant-avatar::after',
    );
    assert.match(block, /inset-inline-end:\s*-3px\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])right\s*:/);
});

test('members rail divider sits on the inline start', () => {
    const block = blockFor(source, '.members-sidebar');
    assert.match(block, /border-inline-start:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('server settings rail and its tab follow the writing direction', () => {
    const rail = blockFor(source, '.server-settings-sidebar');
    assert.match(rail, /border-inline-end:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(rail, /(?:^|[;\s])border-right\s*:/);

    const tab = blockFor(source, '.server-settings-nav .settings-tab');
    assert.match(tab, /text-align:\s*start\s*;/);
    assert.doesNotMatch(tab, /text-align:\s*(?:left|right)\s*;/);
});

test('channel row border reset is logical', () => {
    const block = blockFor(source, '.channel-item');
    assert.match(block, /border-inline-start:\s*none\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('non-vacuity: no physical inline-axis declarations remain', () => {
    assert.doesNotMatch(
        source,
        /(?:^|[\s;{])(?:left|right|border-left|border-right|padding-left|padding-right|margin-left|margin-right)\s*:/m,
        'every direction-bearing declaration in this file must be logical',
    );
    assert.doesNotMatch(source, /text-align:\s*(?:left|right)\s*;/);
    // The rules above are still real: the tab keeps its geometry.
    assert.match(blockFor(source, '.sidebar-toggle-btn'), /height:\s*48px\s*;/);
});
