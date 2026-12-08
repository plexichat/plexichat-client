/**
 * Vite's manualChunks() decides which modules are pulled into which emitted
 * chunk. Rollup adds the unassigned dependencies of a manually-created chunk
 * into that same chunk. The Suite launcher imports the shared API layer
 * (api/{core,state,facade,suite,sum,stash,...}), so without an explicit
 * assignment those API primitives get absorbed into the lazy `launcher-core`
 * chunk. Every other HTML entry imports the API facade, which then statically
 * imports launcher-core -- dragging the whole Suite launcher graph
 * (sheets/workspace/formulas, >1 MB) onto the login/register/oauth critical
 * path.
 *
 * This pins the shipped manualChunks() extracted from the real vite.config.js:
 * the API layer must be its own small, independently-cacheable chunk and the
 * existing Suite split must be preserved.
 *
 * Run with: node scripts/run-node-test.mjs tests/unit/api-core-chunk.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');
const bodyMatch = config.match(
    /manualChunks\(id\) \{([\s\S]*?)return undefined;\s*\n\s*\}/,
);
assert.ok(bodyMatch, 'manualChunks(id) was not found in vite.config.js');
// Self-contained: the body only uses its `id` parameter and local variables.
const manualChunks = new Function('id', `${bodyMatch[1]}return undefined;`);

const id = (rel) => `/repo/plexichat-client/src/js/${rel}`;

test('shared API modules are pinned to api-core, not absorbed by launcher-core', () => {
    const apiModules = [
        'api/core.js',
        'api/state.js',
        'api/facade.js',
        'api/url-safety.js',
        'api/config-dedup.js',
        'api/search-dedup.js',
        'api/search.js',
        'api/index.js',
        'api/suite.js',
        'api/sum.js',
        'api/stash.js',
        'api/artifacts.js',
        'api/storage-quota.js',
    ];
    for (const rel of apiModules) {
        assert.equal(
            manualChunks(id(rel)),
            'api-core',
            `${rel} must be assigned to api-core`,
        );
    }
});

test('shared UI leaves are pinned so lazy artifact chunks cannot pull them in', () => {
    // ui/tooltip.js is imported synchronously by both the settings page and
    // the chat shell, but also by the lazy artifact editors. Without a pin it
    // is absorbed into `artifact-adapters`, so settings.html preloads the
    // whole editor + Suite launcher graph for a page that opens neither.
    assert.equal(manualChunks(id('ui/tooltip.js')), 'ui-shared');
});

test('the Suite launcher split is preserved', () => {
    assert.equal(manualChunks(id('suite/launcher.js')), 'launcher-core');
    assert.equal(manualChunks(id('suite/launcher/router.js')), 'launcher-core');
    // The leaf shared helpers imported synchronously by the chat shell are
    // pinned to their own small chunk so the lazy launcher does not drag the
    // whole Suite graph onto the chat critical path.
    assert.equal(manualChunks(id('suite/shared/search.js')), 'suite-utils');
    assert.equal(manualChunks(id('suite/shared/navigation.js')), 'suite-utils');
    assert.equal(manualChunks(id('suite/shared/roving-tabindex.js')), 'suite-utils');
    assert.equal(
        manualChunks(id('suite/shared/download-filename.js')),
        'suite-utils',
    );
    assert.equal(
        manualChunks(id('suite/registry/app-manifests.js')),
        'suite-utils',
    );
    assert.equal(
        manualChunks(id('suite/apps/plexisum/formula-engine/functions/math.js')),
        'launcher-formulas',
    );
    assert.equal(
        manualChunks(id('suite/apps/plexisum/workspace/grid.js')),
        'launcher-workspace',
    );
    assert.equal(manualChunks(id('suite/apps/plexisum/sheet.js')), 'launcher-sheets');
});

test('unrelated local modules keep their existing chunk assignments', () => {
    assert.equal(manualChunks(id('servers.js')), 'chat-servers');
    assert.equal(manualChunks(id('voice.js')), 'chat-voice');
    assert.equal(manualChunks(id('plexiscript.js')), 'artifact-adapters');
    assert.equal(manualChunks(id('unrelated.js')), undefined);
});
