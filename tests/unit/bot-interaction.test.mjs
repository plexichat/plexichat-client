import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

globalThis.PlexiAPI = {
    respondToInteraction: async (token, payload) => {
        globalThis.lastInteractionResponse = { token, payload };
    }
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/bot-interaction.js');


test('numeric gateway PING is normalized and responds with the interaction token', async () => {
    globalThis.lastInteractionResponse = null;
    window.BotInteractionHandler.handleInteraction({
        id: 'interaction-1',
        application_id: 'app-9',
        type: 1,
        token: 'int-token',
        data: { type: 1 }
    });

    await new Promise((resolve) => {
        setImmediate(() => resolve());
    });
    assert.deepEqual(globalThis.lastInteractionResponse, {
        token: 'int-token',
        payload: { application_id: 'app-9', type: 1 }
    });
});

test('numeric application-command payload keeps command data without replacing envelope type', () => {
    let handled = null;
    window.BotInteractionHandler.handleCommand = (data) => { handled = data; };
    window.BotInteractionHandler.handleInteraction({
        application_id: 'app-9',
        type: 2,
        token: 'int-token',
        guild_id: 'guild-4',
        user: { id: 'user-7' },
        message: { id: 'message-8' },
        data: { type: 1, name: 'ping', options: [] }
    });

    assert.equal(handled.type, 'APPLICATION_COMMAND');
    assert.equal(handled.name, 'ping');
    assert.equal(handled.token, 'int-token');
    assert.equal(handled.server_id, 'guild-4');
    assert.equal(handled.user_id, 'user-7');
    assert.equal(handled.message_id, 'message-8');
});
