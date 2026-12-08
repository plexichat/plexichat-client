import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Creating a server from a template first POSTs the server and then creates
// each template channel. The backend already seeds a new server with a default
// #general channel, and every non-blank template lists a #general too, so the
// template used to add a second channel with the same name. Mentions, links
// and the sidebar cannot tell two same-named channels apart.
//
// Both createServer twins (the modular server-actions.js and the
// parts/server-unread-create.js one that also owns the unread badges) now
// probe the new server's existing channels and skip template entries whose
// name already exists. A failed probe must not drop channels: the old
// behaviour (attempt them all) is kept.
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

window.loadServers = async () => {};
window.selectServer = () => {};

/**
 * Install a PlexiAPI stub and return the calls and toasts it collects.
 * @param {Array|Object|undefined} existing - getServerChannels result; omitted
 *     entirely when undefined, to model an API without the probe.
 * @param {string[]} [refuseNames] - Template channels the server refuses.
 */
function installApi(existing, refuseNames = []) {
    const created = [];
    const probedFor = [];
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
    if (existing !== undefined) {
        globalThis.PlexiAPI.getServerChannels = async (serverId) => {
            probedFor.push(serverId);
            return existing;
        };
    }
    return { created, probedFor, toasts };
}

const TWINS = [
    ['server-actions.js', fromActions],
    ['server-unread-create.js', fromParts],
];

for (const [label, createServer] of TWINS) {
    test(`${label}: the server's default #general is not created a second time`, async () => {
        const { created, probedFor, toasts } = installApi([
            { id: 'c-default', name: 'general', channel_type: 'text' },
        ]);
        const result = await createServer('Team', null, 'business');
        assert.equal(result.id, 'server-1');
        assert.deepEqual(probedFor, ['server-1'], 'the probe targets the new server');
        assert.equal(created.includes('general'), false, 'no duplicate #general');
        assert.deepEqual(created, ['announcements', 'random', 'team-huddle']);
        const success = toasts.filter((t) => t.tone === 'success');
        assert.equal(success.length, 1);
        assert.match(success[0].message, /Server created!/);
        assert.equal(toasts.some((t) => t.tone === 'error'), false);
    });

    test(`${label}: the existing-name match is case-insensitive`, async () => {
        const { created } = installApi([
            { id: 'c-default', name: 'General', channel_type: 'text' },
        ]);
        await createServer('Team', null, 'business');
        assert.equal(created.includes('general'), false);
    });

    test(`${label}: a failed probe still applies the whole template`, async () => {
        const { created, toasts } = installApi({ error: { message: 'Not found' } });
        await createServer('Team', null, 'business');
        assert.deepEqual(created, ['announcements', 'general', 'random', 'team-huddle']);
        assert.equal(toasts.some((t) => t.tone === 'error'), false);
    });

    test(`${label}: a refused non-default channel is still reported`, async () => {
        const { created, toasts } = installApi(
            [{ id: 'c-default', name: 'general', channel_type: 'text' }],
            ['incidents'],
        );
        await createServer('Team', null, 'engineering');
        assert.equal(created.includes('general'), false);
        assert.equal(created.includes('incidents'), true);
        const errors = toasts.filter((t) => t.tone === 'error');
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, /incidents/);
    });
}
