/**
 * Server settings webhooks list: reserve a height floor while the one-line
 * loading spinner paints.
 *
 * server-settings-ui.js places #server-webhooks-list inside the "Existing
 * Webhooks" settings-card, directly above the "Test Execute" settings-card.
 * loadServerWebhooks() calls showElementLoading(list, 'Loading webhooks...'),
 * which clears the host down to a single spinner line while
 * getServerWebhooks() is in flight. The settled host is a stack of
 * .webhook-item cards (header + meta + actions), so every fetch pushed the
 * "Test Execute" card below down by tens of pixels. A token-backed min-height
 * keeps the geometry stable across the loading -> content swap.
 *
 * Scalar CSS/JS text assertions only -- no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/servers.css', import.meta.url), 'utf8');
const data = readFileSync(new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url), 'utf8');

/** Return the declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in servers.css`);
    return match[2];
}

const FLOOR_SELECTOR = '.webhooks-list';

test('async webhooks list host declares a token-backed height floor', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.match(
        body,
        /min-height:\s*calc\(var\(--space-2xl\)\s*\*\s*2\)\s*;/,
        'the reserved floor must come from the spacing scale, not a guessed pixel literal',
    );
    assert.doesNotMatch(body, /min-height:\s*\d+px\s*;/, 'no hardcoded pixel height');
});

test('the floor is scoped to the block host, not a broad attribute selector', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.doesNotMatch(body, /data-loading/, 'the floor must stay on the host itself');
    assert.doesNotMatch(css, /\[data-loading\][^{]*\{[^}]*min-height:/);
    // The settled rows keep their own layout; only the host reserves height.
    assert.match(css, /\.webhook-item\s*\{/);
});

test('the cause is real: one-line spinner, settled cards, card below', () => {
    assert.match(data, /showElementLoading\(\s*list,\s*'Loading webhooks\.\.\.'\s*\)/);
    assert.match(data, /renderServerWebhooksList\(/);
    assert.match(ui, /<div id="server-webhooks-list" class="webhooks-list">/);
    const hostAt = ui.indexOf('id="server-webhooks-list"');
    const belowAt = ui.indexOf('<h3>Test Execute</h3>');
    assert.ok(hostAt !== -1 && belowAt > hostAt, 'the Test Execute card must sit below the async host');
});
