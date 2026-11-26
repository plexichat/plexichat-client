/**
 * The OAuth provider controls on the login page trigger an action (startOAuth)
 * via an onclick handler in src/js/login.js; they do not navigate anywhere.
 * They were anchors with a placeholder href="#", which gives screen-reader and
 * keyboard users link semantics for a button action and exposes a dead link to
 * middle-click / copy-link. They must be native <button type="button">.
 *
 * This is a source/attribute-level regression test: it reads the HTML text and
 * inspects tag names and attributes, with no happy-dom DOM construction or
 * deep-diff (see scripts/run-node-test.mjs for why those are unsafe here).
 *
 * Run with: node scripts/run-node-test.mjs tests/unit/oauth-provider-controls-are-buttons.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const INDEX = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'index.html');
const source = readFileSync(INDEX, 'utf8');

const PROVIDERS = [
    { provider: 'google', label: 'Google' },
    { provider: 'github', label: 'GitHub' },
    { provider: 'microsoft', label: 'Microsoft' },
];

function oauthContainerHtml() {
    const match = /<div\b[^>]*\bid=["']oauth-container["'][^>]*>([\s\S]*?)<\/div>/i.exec(source);
    assert.ok(match, 'oauth-container not found in src/index.html');
    return match[1];
}

function controls(html) {
    const found = [];
    for (const match of html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
        found.push({ tag: match[1].toLowerCase(), attrs: match[2], body: match[3] });
    }
    return found;
}

function hasAttr(attrs, name, value) {
    return new RegExp(`\\b${name}\\s*=\\s*["']${value}["']`, 'i').test(attrs);
}

test('OAuth container exists with all three provider controls', () => {
    const all = controls(oauthContainerHtml());
    for (const { provider } of PROVIDERS) {
        assert.ok(
            all.some((control) => hasAttr(control.attrs, 'id', `oauth-${provider}`)),
            `missing oauth-${provider} control in src/index.html`,
        );
    }
});

test('OAuth provider controls are buttons, never placeholder links', () => {
    const all = controls(oauthContainerHtml());
    for (const control of all) {
        assert.notEqual(
            control.tag,
            'a',
            `OAuth control must not be an <a> with a placeholder href: <a${control.attrs}>`,
        );
        assert.doesNotMatch(
            control.attrs,
            /\bhref\s*=/i,
            `OAuth control must not carry an href: <${control.tag}${control.attrs}>`,
        );
    }
});

test('each OAuth provider button keeps its id, data-provider and visible label', () => {
    const all = controls(oauthContainerHtml());
    for (const { provider, label } of PROVIDERS) {
        const control = all.find((item) => hasAttr(item.attrs, 'id', `oauth-${provider}`));
        assert.ok(control, `missing oauth-${provider} control`);
        assert.equal(control.tag, 'button', `oauth-${provider} must be a <button>`);
        assert.match(
            control.attrs,
            /\btype\s*=\s*["']button["']/i,
            `oauth-${provider} must be type="button" so it cannot submit a form`,
        );
        assert.ok(
            hasAttr(control.attrs, 'data-provider', provider),
            `oauth-${provider} lost its data-provider="${provider}" hook`,
        );
        const visibleText = control.body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
        assert.equal(visibleText, label, `oauth-${provider} label changed`);
    }
});
