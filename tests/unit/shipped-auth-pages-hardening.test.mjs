// The classic scripts under public/js/ (copied verbatim into dist/js/) are the
// bytes the browser actually runs. A hardened twin under src/js/ is dead code
// unless an HTML entry imports it as a module, so these tests evaluate the
// shipped source directly. They pin the security fixes that must exist in the
// shipped copies:
//   * reset tokens are read from the URL fragment only, never ?token=;
//   * every localStorage access goes through a guarded helper that cannot
//     throw (blocked storage must not abort the page);
//   * server/user-controlled values reach the DOM through safe sinks only
//     (textContent / .value), never as parsed markup;
//   * the scripts tolerate a document without their expected elements.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const shipped = (name) => readFileSync(
    new URL(`../../public/js/${name}`, import.meta.url),
    'utf8',
);

const resetSource = shipped('reset-password-page.js');
const forgotSource = shipped('forgot-password-page.js');
const registerSource = shipped('register-page.js');

function makeWindow(url = 'https://host/app.html') {
    return new Window({ url });
}

function tick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function blockedStorage() {
    return {
        getItem() { throw new Error('storage denied'); },
        setItem() { throw new Error('storage denied'); },
        removeItem() { throw new Error('storage denied'); },
    };
}

function resetFixture(win) {
    win.document.body.innerHTML = `
        <form id="reset-password-form">
            <input id="token" value="">
            <input id="password" type="password" value="hunter2!">
            <input id="confirm-password" type="password" value="hunter2!">
            <button id="submit-btn" type="submit">Reset Password</button>
        </form>
        <div id="error-message"></div>`;
}

function forgotFixture(win) {
    win.document.body.innerHTML = `
        <form id="forgot-password-form">
            <input id="email" value="user@example.com">
            <button id="submit-btn" type="submit">Send Reset Token</button>
        </form>
        <div id="error-message"></div>
        <div id="success-message"></div>`;
}

function registerFixture(win) {
    win.document.body.innerHTML = `
        <div class="auth-header"><h1></h1><p></p></div>
        <input id="invite-code">
        <input id="server-address">
        <div id="server-address-group"></div>`;
}

test('shipped reset page reads the token from the fragment and scrubs the URL', () => {
    const win = makeWindow(
        'https://host/reset-password.html?token=query-leak#token=frag-123',
    );
    resetFixture(win);

    win.eval(resetSource);

    assert.equal(
        win.document.getElementById('token').value,
        'frag-123',
        'the fragment token must be preferred',
    );
    assert.ok(!win.location.href.includes('frag-123'), 'fragment token must be scrubbed');
    assert.ok(
        !win.location.href.includes('query-leak'),
        'the scrub must also drop a lingering query token',
    );
});

test('shipped reset page never reads a ?token= query parameter', () => {
    const win = makeWindow('https://host/reset-password.html?token=query-leak');
    resetFixture(win);

    win.eval(resetSource);

    assert.equal(
        win.document.getElementById('token').value,
        '',
        '?token= must never be prefilled (logs/history/Referer leak)',
    );
});

test('shipped page scripts survive a document without their elements', () => {
    for (const source of [resetSource, forgotSource, registerSource]) {
        const win = makeWindow('https://host/blank.html');
        assert.doesNotThrow(() => win.eval(source));
    }
});

test('shipped password pages still submit when localStorage throws', async () => {
    for (const [source, fixture, url, endpoint] of [
        [forgotSource, forgotFixture, 'forgot-password.html', 'password-reset/request'],
        [resetSource, resetFixture, 'reset-password.html', 'password-reset/confirm'],
    ]) {
        const win = makeWindow(`https://host/${url}`);
        Object.defineProperty(win, 'localStorage', {
            configurable: true,
            value: blockedStorage(),
        });
        fixture(win);

        let calls = 0;
        let fetchedUrl = '';
        win.fetch = async (requestUrl) => {
            calls += 1;
            fetchedUrl = requestUrl;
            return { ok: true, json: async () => ({ error: { message: 'stop here' } }) };
        };

        assert.doesNotThrow(() => win.eval(source));
        win.document.querySelector('form').dispatchEvent(
            new win.Event('submit', { bubbles: true, cancelable: true }),
        );
        await tick();

        assert.equal(calls, 1, `${url}: guarded storage must not abort submit`);
        assert.match(fetchedUrl, new RegExp(`/api/v1/auth/${endpoint}$`));
    }
});

test('shipped register page survives blocked storage and still configures the form', () => {
    const win = makeWindow('https://host/register.html?invite=abc123');
    Object.defineProperty(win, 'localStorage', {
        configurable: true,
        value: blockedStorage(),
    });
    win.PLEXICHAT_CONFIG = { serverUrl: 'https://api.example.com', hideServerField: true };
    registerFixture(win);

    assert.doesNotThrow(() => win.eval(registerSource));

    assert.equal(win.document.getElementById('invite-code').value, 'abc123');
    assert.equal(win.document.getElementById('server-address').value, 'https://api.example.com');
    assert.equal(win.document.getElementById('server-address-group').style.display, 'none');
});

test('shipped register page prefills from a stored server address', () => {
    const win = makeWindow('https://host/register.html');
    win.localStorage.setItem('plexichat_server_url', 'https://stored.example.com');
    registerFixture(win);

    win.eval(registerSource);

    assert.equal(win.document.getElementById('server-address').value, 'https://stored.example.com');
});

test('shipped pages insert server/user values as text, never as markup', async () => {
    const payload = '</div><img src=x onerror="window.__xss=1">';

    // A server error message is placed with textContent, not innerHTML.
    const reset = makeWindow('https://host/reset-password.html#token=t');
    resetFixture(reset);
    reset.fetch = async () => ({
        ok: true,
        json: async () => ({ error: { message: payload } }),
    });
    reset.eval(resetSource);
    reset.document.querySelector('form').dispatchEvent(
        new reset.Event('submit', { bubbles: true, cancelable: true }),
    );
    await tick();

    const errorEl = reset.document.getElementById('error-message');
    assert.equal(errorEl.textContent, payload, 'error text must be preserved verbatim');
    assert.equal(errorEl.querySelector('img'), null, 'server text must not become an element');
    assert.equal(reset.__xss, undefined, 'no injected handler may execute');

    // An invite code from the query string is placed via .value, not innerHTML.
    const register = makeWindow(
        `https://host/register.html?invite=${encodeURIComponent(payload)}`,
    );
    registerFixture(register);
    register.eval(registerSource);

    const inviteEl = register.document.getElementById('invite-code');
    assert.equal(inviteEl.value, payload, 'invite text must be preserved verbatim');
    assert.equal(inviteEl.querySelector('img'), null, 'invite text must not become an element');
    assert.equal(register.__xss, undefined, 'no injected handler may execute');
});
