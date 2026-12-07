/**
 * WCAG 1.4.10 reflow guard for the server-invites rows.
 *
 * server-settings-data.js renders each invite as a `.invite-item` flex row:
 * `.invite-info` (server-controlled invite code / inviter username) beside a
 * sibling `.delete-invite-btn`. `.invite-info` was a flex column with the
 * default `min-width: auto`, and `.invite-creator` paints the server-supplied
 * `invite.inviter.username` with no shrink or truncation rule. A single
 * unbreakable username therefore set the column's automatic minimum size and
 * widened the row past the settings pane, clipping the sibling Delete control
 * with no way to scroll to it at 400% zoom.
 *
 * The parallel `.ban-item` row already carries this guard (`.ban-info` +
 * `.ban-username`); the invite row did not. Fix: let the column shrink
 * (`min-width: 0`) and give the username the standard ellipsis pattern.
 * Geometry only -- colours, type and spacing are untouched.
 *
 * Reads the stylesheet and renderer source directly -- scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/channels.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-settings-data.js');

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

test('invite row still renders the server-controlled inviter beside Delete', () => {
    assert.match(js, /class="invite-item/, 'the invites list is still a flex row');
    assert.match(js, /class="invite-info"/, 'the shrinkable info column still exists');
    assert.match(
        js,
        /class="invite-creator">by \$\{escapeHtml\(invite\.inviter\?\.username \|\| 'Unknown'\)\}/,
        'server-supplied inviter username is still row content',
    );
    assert.match(
        js,
        /class="btn btn-small btn-danger delete-invite-btn"/,
        'the Delete control remains a sibling in the same row',
    );
});

test('invite row keeps its space-between flex layout', () => {
    assert.match(
        css,
        /\.invite-item,\s*\.ban-item\s*\{[^}]*display:\s*flex\b[^}]*justify-content:\s*space-between\b/,
        'the invite row is still a space-between flex row',
    );
});

test('invite info column is shrinkable so a long name cannot push Delete out', () => {
    const blocks = blocksFor('.invite-info');
    assert.ok(
        blocks.some((b) => /\bmin-width:\s*0\b/.test(b)),
        'min-width: 0 lets the column shrink below its unbreakable min-content width',
    );
});

test('server-controlled inviter name truncates once the column can shrink', () => {
    const blocks = blocksFor('.invite-creator');
    assert.ok(blocks.some((b) => /\bwhite-space:\s*nowrap\b/.test(b)));
    assert.ok(blocks.some((b) => /\boverflow:\s*hidden\b/.test(b)));
    assert.ok(blocks.some((b) => /\btext-overflow:\s*ellipsis\b/.test(b)));
});
