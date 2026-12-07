// L23i regression: a role's colour was conveyed by hue alone. In the
// server-settings Roles list the colour chip was an empty span with no
// text, no aria cue and no hex anywhere in the row's accessible name; in
// the Create/Edit Role dialog the native colour input showed only a
// swatch. Colour-blind / greyscale users could not tell roles apart by
// colour or read back the exact value. The hex is now printed as visible
// text, named in the row label, and mirrored into the picker's output;
// the decorative dot is aria-hidden. Plain stubs + scalar assertions
// only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROLES_URL = new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url);
const CSS_URL = new URL('../../src/css/features/members.css', import.meta.url);

// Minimal globals required by server-roles.js and its transitive imports at load.
globalThis.window = { showToast() {}, PlexiAPI: null };
globalThis.document = {
    createElement: () => ({ style: {} }),
    getElementById: () => null,
    body: { appendChild() {} },
    querySelectorAll: () => [],
};
globalThis.AppState = { servers: [], permissions: {}, roles: {} };
globalThis.showElementLoading = () => {};
globalThis.Event = function Event() {};

const { renderRolesList } = await import(
    '../../src/js/modules/servers/parts/server-roles.js?role-color-hex-cue'
);

function render(roles) {
    const list = { innerHTML: '', querySelectorAll: () => [] };
    globalThis.document.getElementById = (id) => (id === 'roles-list' ? list : null);
    renderRolesList('srv1', roles);
    return list.innerHTML;
}

test('a valid role colour is printed as hex text and named in the row label', () => {
    const html = render([
        { id: 'r1', name: 'Admin', color: '#ff0000', permissions: { 'server.manage': true } },
    ]);
    assert.match(html, /<span class="role-color-hex">#ff0000<\/span>/,
        'visible hex text cue, not hue alone');
    assert.match(html, /aria-label="Admin, 1 permissions, color #ff0000"/,
        'accessible name carries the hex value');
    assert.match(html, /class="role-dot" aria-hidden="true"/,
        'decorative dot is hidden from assistive tech');
});

test('a missing or invalid colour emits no hex cue and no "color undefined"', () => {
    const html = render([
        { id: 'r2', name: 'Plain', color: '', permissions: {} },
        { id: 'r3', name: 'Evil', color: 'red;background-image:url(https://evil.example/x)', permissions: {} },
        { id: 'r4', name: 'Short', color: '#f00', permissions: {} },
    ]);
    assert.equal(html.includes('role-color-hex'), false, 'no hex span without a strict #RRGGBB colour');
    assert.equal(html.includes('color undefined'), false);
    assert.equal(html.includes('color #'), false, 'invalid colours are not named as hex');
    assert.equal(html.includes('evil.example'), false, 'injected colour text never reaches markup');
    assert.equal((html.match(/aria-hidden="true"/g) || []).length, 3, 'every dot is decorative');
    assert.match(html, /aria-label="Plain, 0 permissions"/, 'label unchanged without a colour');
});

test('the picker mirrors its swatch into a visible, described hex output', () => {
    const src = readFileSync(ROLES_URL, 'utf8');
    assert.match(src, /<input type="color" id="role-color" value="#99aab5" aria-describedby="role-color-hex">/,
        'colour input is described by its hex output');
    assert.match(src, /<output id="role-color-hex" class="role-color-hex" for="role-color">#99aab5<\/output>/,
        'visible hex output seeded with the default colour');
    assert.match(src, /function syncRoleColorHex\(\) \{[^}]*getElementById\('role-color-hex'\)/,
        'sync helper reads the output node');
    assert.match(src, /querySelector\('#role-color'\)\?\.addEventListener\('input', syncRoleColorHex\)/,
        'dragging the swatch updates the hex text live');
    const opens = src.match(/syncRoleColorHex\(\);\n\s+document\.getElementById\('role-(?:hoist|mentionable)'\)/g) || [];
    assert.equal(opens.length >= 2, true, 'create and edit opens both seed the hex output');
});

test('the hex cue reads as muted metadata beside the permission count', () => {
    const css = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const block = css.match(/\.role-color-hex\s*\{([^}]*)\}/);
    assert.ok(block, '.role-color-hex rule exists');
    assert.match(block[1], /font-size:\s*var\(--text-xs\)/);
    assert.match(block[1], /color:\s*var\(--text-muted\)/);
});
