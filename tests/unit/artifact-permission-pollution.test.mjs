/**
 * Regression: artifact permission gates must read grant keys from OWN
 * properties. A polluted Object.prototype (e.g. a server payload merged into
 * `{}`) used to make inherited `can_edit` / `artifact.edit` / `can_delete`
 * keys grant edit and delete rights to every viewer, even non-authors with no
 * server grant. The server would then reject the action with 403, but the
 * unauthorized affordance was already exposed (edit-then-denied).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

await import('../../src/js/artifact-panel.js');
const { canEdit } = window.ArtifactPanel;
const { resolveArtifactCanDelete } = await import('../../src/js/api/artifacts.js');
const { canEditBoard } = await import('../../src/js/suite/apps/plexiboard/readonly.js');

const GRANT_KEYS = ['artifact.edit', 'can_edit', 'can_delete'];

/** Run `fn` while `Object.prototype` carries every grant key as an inherited allow. */
function withInheritedGrants(fn) {
    for (const key of GRANT_KEYS) Object.prototype[key] = true;
    try {
        return fn();
    } finally {
        for (const key of GRANT_KEYS) delete Object.prototype[key];
    }
}

// The sibling canEdit implementations are static-pinned: each must read the
// projection and the fallback grants through an own-property guard.
const CAN_EDIT_SOURCES = [
    'artifact-panel.js',
    'artifact-editor.js',
    'plexiscribe.js',
    'plexiscript.js',
    'whiteboard.js',
];
for (const file of CAN_EDIT_SOURCES) {
    test(`${file} canEdit reads grants from own properties`, () => {
        const source = fs.readFileSync(new URL(`../../src/js/${file}`, import.meta.url), 'utf8');
        const start = source.indexOf('function canEdit(artifact) {');
        assert.ok(start !== -1, `${file} exposes canEdit`);
        const block = source.slice(start, start + 1600);
        assert.ok(
            /hasOwnProperty\.call\([^\n]*can_edit/.test(block) || file === 'artifact-editor.js',
            'projection can_edit is own-checked (editor has no projection branch)',
        );
        assert.match(block, /hasOwnProperty\.call\([^\n]*artifact\.edit/,
            'artifact.edit fallback is own-checked');
    });
}

test('inherited artifact.edit / can_edit cannot grant edit to a foreign viewer', () => {
    withInheritedGrants(() => {
        // A non-author with an empty projection and empty server perms.
        window.AppState = { currentUser: { id: '222' }, currentServer: { permissions: {} } };
        const foreign = { id: '1', author_id: '111', my_permissions: {} };
        assert.equal(canEdit(foreign), false);

        // No projection at all still must not fall through to a prototype grant.
        assert.equal(canEdit({ id: '1', author_id: '111' }), false);
    });
});

test('an explicit own can_edit / artifact.edit grant still works under pollution', () => {
    withInheritedGrants(() => {
        window.AppState = { currentUser: { id: '222' }, currentServer: null };
        assert.equal(canEdit({ id: '1', author_id: '111', my_permissions: { can_edit: true } }), true);
        assert.equal(canEdit({ id: '1', author_id: '111', my_permissions: { can_edit: false } }), false);

        window.AppState = {
            currentUser: { id: '222', permissions: { 'artifact.edit': true } },
            currentServer: null,
        };
        assert.equal(canEdit({ id: '1', author_id: '111' }), true);
    });
});

test('inherited can_delete cannot grant delete to a foreign viewer', () => {
    withInheritedGrants(() => {
        const foreign = { id: '1', author_id: '111', my_permissions: {} };
        assert.equal(resolveArtifactCanDelete(foreign, { id: '222' }), false);
        assert.equal(resolveArtifactCanDelete({ id: '1', author_id: '111' }, { id: '222' }), false);
    });
});

test('an explicit own can_delete grant still works under pollution', () => {
    withInheritedGrants(() => {
        assert.equal(
            resolveArtifactCanDelete(
                { id: '1', author_id: '111', my_permissions: { can_delete: true } },
                { id: '222' },
            ),
            true,
        );
        // Own denial still wins even for the author.
        assert.equal(
            resolveArtifactCanDelete(
                { id: '1', author_id: '222', my_permissions: { can_delete: false } },
                { id: '222' },
            ),
            false,
        );
    });
});

test('inherited can_edit cannot grant board editing to a foreign viewer', () => {
    withInheritedGrants(() => {
        assert.equal(canEditBoard({ my_permissions: {} }), false);
        assert.equal(canEditBoard({ permissions: [] }), false);
        assert.equal(canEditBoard({}), false);
    });
});

test('an explicit own board grant still works under pollution', () => {
    withInheritedGrants(() => {
        assert.equal(canEditBoard({ my_permissions: { can_edit: true } }), true);
        assert.equal(canEditBoard({ my_permissions: { can_edit: false } }), false);
        assert.equal(canEditBoard({ scopes: ['artifact.edit'] }), true);
        assert.equal(canEditBoard({ owner_id: 7 }, { currentUserId: 7 }), true);
    });
});
