import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A template server is created first and its channels one by one afterwards.
// PlexiAPI resolves with {error} rather than throwing, so a refused channel used
// to vanish without a word while the flow still toasted "Server created!" --
// the user believed the template was applied in full. Both createServer twins
// (the modular server-actions.js and the parts/server-unread-create.js one that
// also owns the unread badges) now collect the refusals and report them.
//
// The modules wire themselves onto `window` and talk to the rest of the app
// through globals, so the test installs a DOM and stubs those globals instead
// of importing the app bundle.

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = { servers: [], channels: {} };

const { createServer: fromActions } = await import(
    '../../src/js/modules/servers/server-actions.js'
);
const { createServer: fromParts } = await import(
    '../../src/js/modules/servers/parts/server-unread-create.js'
);

// Both files bind their own rail refresh onto `window`, and createServer reads
// it back off `window` when it runs, so replacing them here keeps the module
// graph (channels, members, permissions) out of this test.
window.loadServers = async () => {};
window.selectServer = () => {};

/**
 * Install a PlexiAPI stub and return the calls and toasts it collects.
 * @param {string[]} [refuseNames] - Template channels the server refuses.
 */
function installApi(refuseNames = []) {
    const created = [];
    const toasts = [];
    window.showToast = (message, tone) => toasts.push({ message, tone });
    globalThis.PlexiAPI = {
        async createServer() {
            return { id: 'server-1', name: 'Team' };
        },
        async createChannel(serverId, payload) {
            created.push(payload.name);
            if (refuseNames.includes(payload.name)) {
                return { error: { message: 'Missing permission' } };
            }
            return { id: `channel-${payload.name}` };
        },
    };
    return { created, toasts };
}

const TWINS = [
    ['server-actions.js', fromActions],
    ['server-unread-create.js', fromParts],
];

for (const [label, createServer] of TWINS) {
    test(`${label}: a fully applied template reports success`, async () => {
        const { created, toasts } = installApi();
        const result = await createServer('Team', null, 'business');
        assert.equal(result.id, 'server-1');
        assert.equal(created.length, 4, 'every template channel was attempted');
        const success = toasts.filter((t) => t.tone === 'success');
        assert.equal(success.length, 1, 'exactly one success toast');
        assert.match(success[0].message, /Server created!/);
        assert.equal(
            toasts.some((t) => t.tone === 'error'),
            false,
            'no failure is reported when none happened',
        );
    });

    test(`${label}: a refused template channel is reported, not swallowed`, async () => {
        const { created, toasts } = installApi(['incidents']);
        await createServer('Team', null, 'engineering');
        assert.equal(created.length, 6, 'the rest of the template is still attempted');
        const errors = toasts.filter((t) => t.tone === 'error');
        assert.equal(errors.length, 1, 'one failure toast');
        assert.match(errors[0].message, /incidents/, 'the refused channel is named');
        assert.match(errors[0].message, /failed/);
        assert.equal(
            toasts.filter((t) => t.tone === 'success').length,
            0,
            'a partial template is not reported as a clean success',
        );
    });
}
