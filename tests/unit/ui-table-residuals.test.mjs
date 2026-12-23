/**
 * Residual table/list presentation defects recorded by the ui-data-tables
 * audit (see /tmp/opencode/ui-data-tables-result.txt NOTES).
 *
 * Four areas that were real UI defects but outside that lane's scope:
 *   1. #user-audit-logs-list rows had no CSS at all -- no surface, padding,
 *      icon box or text hierarchy -- because every `.feature-list*` base rule
 *      is scoped to another panel (#bookmarks-list, #reminders-list, ...).
 *   2. .audit-user / .audit-action / .audit-target are inline spans, so the
 *      intended stacked lines and their margin-bottom never applied.
 *   3. The AutoMod rules empty state was a bare `.empty` div, and `.empty`
 *      has no base rule anywhere; it now uses the shared `.empty-state`
 *      pattern with an explanation.
 *   4. The local workbook grid and the PlexiStash version-compare table still
 *      painted numeric values left-aligned with proportional figures.
 *
 * Source-level assertions only (CSS declaration blocks + renderer source),
 * matching the repo's *-css test convention.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const serversCss = strip(read('../../src/css/features/servers.css'));
const plexisumCss = strip(read('../../src/css/suite/plexisum.css'));
const plexistashCss = strip(read('../../src/css/suite/plexistash.css'));

const reportsJs = read('../../src/js/features/reports.js');
const automodJs = read('../../src/js/modules/servers/parts/server-automod.js');
const localRenderJs = read('../../src/js/suite/apps/plexisum/local-viewer/render.js');
const versionsJs = read('../../src/js/suite/apps/plexistash/versions.js');
const panelsSharingJs = read('../../src/js/suite/apps/plexisum/workspace/panels-sharing.js');

/** All rules as { selector, body }, whitespace-normalized, comments stripped. */
function rules(source) {
    return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
        selector: m[1].replace(/\s+/g, ' ').trim(),
        body: m[2],
    }));
}

/** Declaration block for an exact selector (any line wrapping). */
function ruleBody(source, selector) {
    const norm = selector.replace(/\s+/g, ' ').trim();
    const rule = rules(source).find((r) => r.selector === norm);
    assert.ok(rule, `missing CSS rule: ${selector}`);
    return rule.body;
}

const NO_HARD_CODED_COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

// ---------------------------------------------------------------------------
// 1. User audit logs modal rows
// ---------------------------------------------------------------------------

test('the user audit modal still mounts the shared feature list', () => {
    assert.match(
        reportsJs,
        /id="user-audit-logs-list" class="feature-list"/,
        'the modal list is unchanged (non-vacuity)',
    );
});

test('user audit modal rows get a scoped surface, icon box and text hierarchy', () => {
    const list = ruleBody(serversCss, '#user-audit-logs-list.feature-list');
    assert.match(list, /display:\s*flex\s*;/, 'rows stack in a flex column');
    assert.match(list, /flex-direction:\s*column\s*;/);
    assert.match(list, /gap:\s*6px\s*;/, 'rows are separated');
    assert.match(list, /padding:\s*0\s*;/, 'the list keeps no stray padding');

    const row = ruleBody(serversCss, '#user-audit-logs-list .feature-list-item');
    assert.match(row, /display:\s*flex\s*;/, 'icon and content sit on one row');
    assert.match(row, /align-items:\s*flex-start\s*;/);
    assert.match(row, /padding:\s*10px 12px\s*;/, 'rows have breathing room');
    assert.match(row, /background:\s*var\(--bg-secondary\)\s*;/, 'themed row surface');
    assert.match(row, /border:\s*1px solid var\(--border\)\s*;/, 'row separator');
    assert.match(row, /border-radius:\s*var\(--radius-md\)\s*;/);

    const icon = ruleBody(serversCss, '#user-audit-logs-list .feature-item-icon');
    assert.match(icon, /flex-shrink:\s*0\s*;/);
    assert.match(icon, /width:\s*32px\s*;/);
    assert.match(icon, /height:\s*32px\s*;/);
    assert.match(icon, /background:\s*var\(--accent\)\s*;/, 'themed icon chip');
    assert.match(icon, /color:\s*var\(--color-primary-contrast\)\s*;/, 'contrast-safe glyph ink');

    const content = ruleBody(serversCss, '#user-audit-logs-list .feature-item-content');
    assert.match(content, /flex:\s*1\s*;/);
    assert.match(content, /min-width:\s*0\s*;/, 'long server names can shrink');

    const title = ruleBody(serversCss, '#user-audit-logs-list .feature-item-title');
    assert.match(title, /font-weight:\s*600\s*;/);
    assert.match(title, /color:\s*var\(--text-primary\)\s*;/);
    assert.match(title, /overflow-wrap:\s*anywhere\s*;/, 'long action names wrap');

    const meta = ruleBody(serversCss, '#user-audit-logs-list .feature-item-meta');
    assert.match(meta, /color:\s*var\(--text-muted\)\s*;/);
});

// ---------------------------------------------------------------------------
// 2. Audit entry lines
// ---------------------------------------------------------------------------

test('audit entry text lines are block rows instead of inline spans', () => {
    const spans = ruleBody(serversCss, '.audit-user, .audit-action, .audit-target');
    assert.match(spans, /display:\s*block\s*;/, 'each part owns its line so margin-bottom applies');
    assert.match(spans, /overflow-wrap:\s*anywhere\s*;/, 'the committed reflow fix stays');

    const info = ruleBody(serversCss, '.audit-info');
    assert.match(info, /flex:\s*1\s*;/, 'the info column still fills the row');
    assert.match(info, /min-width:\s*0\s*;/, 'and can still shrink');
});

// ---------------------------------------------------------------------------
// 3. AutoMod rules empty state
// ---------------------------------------------------------------------------

test('the AutoMod rules empty state uses the shared pattern with an explanation', () => {
    assert.doesNotMatch(automodJs, /class="empty"/, 'the bare .empty div is gone');

    const block = automodJs.match(/rulesList\.innerHTML = '([^']*empty-state[^']*)'/)?.[1] ?? '';
    assert.notEqual(block, '', 'the empty state is painted with .empty-state');
    assert.match(block, /role="status"/, 'the empty state is announced');
    assert.match(block, /aria-live="polite"/);
    assert.match(block, /No automod rules/, 'the headline is kept');
    assert.equal(
        (block.match(/<p>/g) || []).length,
        2,
        'a second paragraph explains what the empty list means',
    );
    assert.match(block, /appear here|will run|filter/i, 'the explanation says what rules will do');
});

// ---------------------------------------------------------------------------
// 4. Numeric grids
// ---------------------------------------------------------------------------

test('local workbook cells are classified and numeric cells get tabular right alignment', () => {
    assert.match(localRenderJs, /cellAlignment/, 'the renderer asks for the value ideal alignment');
    assert.match(
        localRenderJs,
        /classList\.toggle\('is-numeric',[^)]*\)/,
        'paint paths tag (and untag) numeric cells',
    );

    const rule = ruleBody(plexisumCss, '.plexisum-local-table td.is-numeric');
    assert.match(rule, /text-align:\s*right\s*;/, 'figures align on the decimal point');
    assert.match(rule, /font-variant-numeric:\s*tabular-nums\s*;/, 'digits have equal advance');

    const base = ruleBody(plexisumCss, '.plexisum-local-table th,\n.plexisum-local-table td');
    assert.doesNotMatch(base, /text-align/, 'text cells keep the table default alignment');
    assert.doesNotMatch(base, /font-variant-numeric/);
});

test('version-compare quantities are marked numeric and aligned', () => {
    assert.match(versionsJs, /isNumericDisplay/, 'display values are classified');
    assert.match(versionsJs, /classList\.add\('is-numeric'\)/, 'numeric cells get the marker class');

    const rule = ruleBody(plexistashCss, '.plexistash-version-compare-table td.is-numeric');
    assert.match(rule, /text-align:\s*right\s*;/, 'sizes align on the decimal point');
    assert.match(rule, /font-variant-numeric:\s*tabular-nums\s*;/, 'digits have equal advance');
});

test('the PlexiSum data-table numeric alignment fix is not regressed (60b98bf1)', () => {
    assert.match(panelsSharingJs, /isNumericValue/, 'the column classifier stays');
    assert.match(panelsSharingJs, /classList\.add\('is-numeric'\)/, 'cells still get the marker');

    const rule = ruleBody(
        plexisumCss,
        '.plexisum-data-table th.is-numeric,\n.plexisum-data-table td.is-numeric',
    );
    assert.match(rule, /text-align:\s*right\s*;/);
    assert.match(rule, /font-variant-numeric:\s*tabular-nums\s*;/);

    const base = ruleBody(plexisumCss, '.plexisum-data-table th,\n.plexisum-data-table td');
    assert.match(base, /text-align:\s*left\s*;/, 'unmarked columns keep the committed left alignment');
});

test('the new rules stay theme-token driven', () => {
    const rules = [
        [serversCss, '#user-audit-logs-list .feature-list-item'],
        [serversCss, '#user-audit-logs-list .feature-item-icon'],
        [serversCss, '#user-audit-logs-list .feature-item-title'],
        [serversCss, '#user-audit-logs-list .feature-item-meta'],
    ];
    for (const [source, selector] of rules) {
        assert.doesNotMatch(
            ruleBody(source, selector),
            NO_HARD_CODED_COLOUR,
            `${selector} must stay theme-aware`,
        );
    }
});
