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

test('gateway __proto__/constructor keys cannot reparent the normalized interaction', () => {
    let handled = null;
    window.BotInteractionHandler.handleCommand = (data) => { handled = data; };
    // JSON.parse keeps __proto__/constructor/prototype as ordinary own keys,
    // exactly like a hostile gateway frame.
    const payload = JSON.parse([
        '{',
        '"application_id":"app-9",',
        '"type":2,',
        '"token":"int-token",',
        '"__proto__":{"envPolluted":true},',
        '"data":{',
        '  "type":1,',
        '  "name":"ping",',
        '  "__proto__":{"dataPolluted":true},',
        '  "constructor":{"prototype":{"ctorPolluted":true}},',
        '  "prototype":{"protoPolluted":true}',
        '}',
        '}'
    ].join(''));

    window.BotInteractionHandler.handleInteraction(payload);

    assert.ok(handled, 'the command must still be dispatched');
    assert.equal(Object.getPrototypeOf(handled), Object.prototype,
        'normalized interaction must keep the default prototype');
    assert.equal(handled.envPolluted, undefined, 'envelope __proto__ must be inert');
    assert.equal(handled.dataPolluted, undefined, 'component __proto__ must be inert');
    assert.equal(handled.constructor, Object, 'constructor key must not shadow the built-in');
    assert.equal(Object.prototype.envPolluted, undefined, 'global Object.prototype untouched');
    assert.equal(Object.prototype.dataPolluted, undefined, 'global Object.prototype untouched');
});

test('bot-controlled button style cannot break out of the class attribute', () => {
    const html = window.BotInteractionHandler.renderButton({
        label: 'Click',
        custom_id: 'btn_1',
        style: '1" onmouseover="alert(1)'
    });

    assert.ok(!/onmouseover/i.test(html), 'style payload must not inject an event handler');
    assert.match(html, /class="interaction-button style-1"/);
});

test('bot-controlled emoji id cannot break out of the img src attribute', () => {
    const html = window.BotInteractionHandler.renderButton({
        label: 'React',
        custom_id: 'btn_2',
        style: 2,
        emoji: { id: '1" onerror="alert(1)//' }
    });

    assert.ok(!/onerror/i.test(html), 'emoji id payload must not inject an event handler');
    assert.ok(!/<img/i.test(html), 'invalid (non-snowflake) emoji id must not produce an img tag');
});

test('valid numeric style and decimal emoji id still render', () => {
    const html = window.BotInteractionHandler.renderButton({
        label: 'Apply',
        custom_id: 'apply',
        style: 5,
        emoji: { id: '123456789012345678' }
    });

    assert.match(html, /class="interaction-button style-5"/);
    assert.match(html, /src="\/api\/v1\/emojis\/123456789012345678\.png"/);
});
