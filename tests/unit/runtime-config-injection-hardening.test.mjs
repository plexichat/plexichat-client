// The classic scripts copied from public/js/ into dist/js/ are the bytes the
// browser actually runs; a hardened twin under src/js/ is dead code unless an
// HTML entry imports it as a module. These tests exercise the shipped source
// so a fix applied only to a twin cannot pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const shipped = (name) => readFileSync(
    new URL(`../../public/js/${name}`, import.meta.url),
    'utf8',
);

const themeInitSource = shipped('theme-init.js');
const configBootstrapSource = shipped('config-bootstrap.js');
const hashCaptureSource = shipped('suite-hash-capture.js');

function makeWindow(url = 'https://host/app.html', config = {}) {
    const window = new Window({ url });
    window.PLEXICHAT_CONFIG = config;
    return window;
}

const UNSAFE_SERVER_URLS = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//attacker.example.com',
    '\\\\attacker.example.com\\share',
    'https://user:pass@api.example.com',
    'https://api.example.com/\u0000evil',
    { toString() { return 'javascript:alert(1)'; } },
];

test('theme-init never publishes an unsafe injected serverUrl', () => {
    for (const serverUrl of UNSAFE_SERVER_URLS) {
        const window = makeWindow('https://host/app.html', { serverUrl, version: 'a.1.0' });
        assert.doesNotThrow(() => window.eval(themeInitSource));
        assert.notEqual(
            window.PLEXICHAT_DEFAULT_SERVER,
            String(serverUrl),
            `unsafe serverUrl must not be published: ${String(serverUrl)}`,
        );
        assert.ok(
            !window.PLEXICHAT_DEFAULT_SERVER
                || /^https?:/.test(window.PLEXICHAT_DEFAULT_SERVER),
            'any published server address must be an http(s) URL',
        );
    }
});

test('theme-init publishes a valid injected serverUrl', () => {
    const window = makeWindow('https://host/app.html', {
        serverUrl: 'https://api.example.com/',
        version: 'a.1.0',
    });
    window.eval(themeInitSource);
    assert.equal(window.PLEXICHAT_DEFAULT_SERVER, 'https://api.example.com/');
});

test('theme-init reflects only bounded, identifier-shaped stored themes', () => {
    for (const bad of ['"><img src=x onerror=alert(1)>', 'a'.repeat(100), 'theme\nnext']) {
        const window = makeWindow();
        window.localStorage.setItem('plexichat-theme', String(bad));
        window.eval(themeInitSource);
        assert.equal(
            window.document.documentElement.getAttribute('data-theme'),
            'ocean',
            `unsafe stored theme must fall back to the default: ${String(bad)}`,
        );
    }

    const window = makeWindow();
    window.localStorage.setItem('plexichat-theme', 'midnight');
    window.eval(themeInitSource);
    assert.equal(window.document.documentElement.getAttribute('data-theme'), 'midnight');
});

test('config-bootstrap never publishes an unsafe injected serverUrl', () => {
    for (const serverUrl of UNSAFE_SERVER_URLS) {
        const window = makeWindow('https://host/login.html', { serverUrl });
        assert.doesNotThrow(() => window.eval(configBootstrapSource));
        assert.ok(
            !window.PLEXICHAT_DEFAULT_SERVER
                || /^https?:/.test(window.PLEXICHAT_DEFAULT_SERVER),
            `unsafe serverUrl must not be published: ${String(serverUrl)}`,
        );
    }
});

test('config-bootstrap keeps a server address already validated by theme-init', () => {
    const window = makeWindow('https://host/login.html', { serverUrl: 'javascript:alert(1)' });
    window.PLEXICHAT_DEFAULT_SERVER = 'https://api.example.com';
    window.eval(configBootstrapSource);
    assert.equal(window.PLEXICHAT_DEFAULT_SERVER, 'https://api.example.com');
});

test('shipped hash capture bounds length and strips control characters', () => {
    const window = makeWindow();
    Object.defineProperty(window.location, 'hash', {
        configurable: true,
        value: '#app=plexiscribe\u0000\u001f' + 'a'.repeat(5000),
    });
    assert.doesNotThrow(() => window.eval(hashCaptureSource));
    const captured = window.PLEXISUITE_INITIAL_HASH;
    assert.ok(captured.length <= 2048, `captured hash must be bounded: ${captured.length}`);
    assert.doesNotMatch(captured, /[\u0000-\u001F\u007F]/, 'control characters must be stripped');
});
