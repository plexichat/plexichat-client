/**
 * The dev/preview route middleware injects the request path into app.html's
 * `data-initial-route` attribute. That value is URL-derived, so two classes of
 * bug matter here:
 *
 *   1. HTML escaping (`"` `<` `>` `&`) must stay intact — dropping it is an
 *      attribute-breakout / XSS.
 *   2. The replacement must use a FUNCTION, not a string. String.replace reads
 *      `$&`, `$'`, `` $` ``, `$1` ... in a string replacement as substitution
 *      patterns, so a path like /app/servers/$&/channels/x spliced the matched
 *      attribute (with its literal quotes) back into the markup. That corrupts
 *      the DOM and lets URL text steer how the page is assembled.
 *
 * The function is extracted from the real vite.config.js so this pins the
 * shipped code, not a copy of it.
 *
 * Run with: node --test tests/unit/initial-route-injection.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');
const body = config.match(
    /function injectInitialRoute\(source, route\) \{\n([\s\S]*?)\n\}/,
);
assert.ok(body, 'injectInitialRoute() was not found in vite.config.js');
// Self-contained: uses only JSON + String.replace. Safe to evaluate directly.
const injectInitialRoute = new Function('source', 'route', body[1]);

const SOURCE = '<div id="plexichat-config" data-initial-route="{}" hidden></div>';
const decodeEntities = (value) => value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
const injectedJson = (html) => {
    const match = /data-initial-route="([^"]*)"/.exec(html);
    assert.ok(match, 'the injected attribute is missing');
    return decodeEntities(match[1]);
};

test('a plain app route is injected as valid, unchanged JSON', () => {
    const route = {
        path: '/app/servers/123/channels/456',
        server_id: '123',
        channel_id: '456',
    };
    const html = injectInitialRoute(SOURCE, route);
    assert.deepEqual(JSON.parse(injectedJson(html)), route);
});

test('markup-significant characters in a route stay HTML-escaped', () => {
    const route = {
        path: '/app/servers/"><img src=x onerror=alert(1)>/channels/x',
        server_id: '"><img src=x onerror=alert(1)>',
        channel_id: 'x',
    };
    const html = injectInitialRoute(SOURCE, route);
    assert.doesNotMatch(html, /<img src=x/, 'raw markup must not reach the document');
    assert.match(html, /&quot;&gt;&lt;img/);
    assert.deepEqual(JSON.parse(injectedJson(html)), route);
});

test("replacement-pattern characters ($&, $', $`, $1) are copied literally", () => {
    // These are exactly the sequences String.replace would otherwise act on.
    const serverId = "$&-$'-$`-$1-$<named>";
    const route = {
        path: `/app/servers/${serverId}/channels/x`,
        server_id: serverId,
        channel_id: 'x',
    };
    const html = injectInitialRoute(SOURCE, route);

    // Only one attribute may exist; a string replacer duplicated its name/text.
    assert.equal(
        (html.match(/data-initial-route="/g) || []).length,
        1,
        'the replacement must not re-insert the matched attribute text',
    );
    const parsed = JSON.parse(injectedJson(html));
    assert.deepEqual(parsed, route, 'URL text must survive byte-for-byte');
});

test('a function replacer is used (no string template passed to replace)', () => {
    const replaceCall = config.match(/source\.replace\(configPattern,[^\n]*/);
    assert.ok(replaceCall, 'config attribute replacement call not found');
    assert.match(
        replaceCall[0],
        /configPattern,\s*\(\)\s*=>/,
        'injectInitialRoute must pass a replacer function, not a replacement string',
    );
});

test('a missing data-initial-route attribute is still rejected', () => {
    assert.throws(
        () => injectInitialRoute('<div id="plexichat-config"></div>', { path: '/app' }),
        /missing data-initial-route/,
    );
});
