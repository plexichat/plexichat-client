import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { STASH_EMPTY_STATES, renderStashEmptyState } = await import('../../src/js/suite/apps/plexistash/empty-states.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('all three variants define a heading, description and CTA label', () => {
    assert.deepEqual(Object.keys(STASH_EMPTY_STATES), ['no-items', 'no-results', 'no-versions']);
    for (const config of Object.values(STASH_EMPTY_STATES)) {
        assert.ok(config.heading && config.detail && config.action && config.icon);
    }
});

test('no-items state renders an Upload files CTA that fires onAction', () => {
    let clicks = 0;
    const node = renderStashEmptyState({ variant: 'no-items', onAction: () => { clicks += 1; } });
    assert.equal(node.dataset.stashEmpty, 'no-items');
    assert.match(node.textContent, /Stash is empty/);
    const action = node.querySelector('.plexistash-empty-action');
    assert.equal(action.textContent, 'Upload files');
    click(action);
    assert.equal(clicks, 1);
});

test('no-results state includes the query as text and offers Clear search', () => {
    const node = renderStashEmptyState({ variant: 'no-results', query: '<img src=x onerror=alert(1)>', onAction: () => {} });
    assert.match(node.textContent, /No matching files/);
    assert.equal(node.querySelector('.plexistash-empty-query').textContent.includes('<img'), true);
    assert.equal(node.querySelector('img'), null, 'query is never parsed as markup');
    assert.equal(node.querySelector('.plexistash-empty-action').textContent, 'Clear search');
});

test('no-versions state is compact and exposes the version upload CTA', () => {
    const node = renderStashEmptyState({ variant: 'no-versions', context: 'extra context', onAction: () => {} });
    assert.equal(node.dataset.stashEmpty, 'no-versions');
    assert.match(node.textContent, /No version history yet/);
    assert.match(node.textContent, /extra context/);
    assert.equal(node.querySelector('.plexistash-empty-action').textContent, 'Upload version');
});

test('no action handler means no button is rendered', () => {
    const node = renderStashEmptyState({ variant: 'no-items' });
    assert.equal(node.querySelector('button'), null);
});

test('workspace renders the no-versions empty state', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /renderStashEmptyState/);
    assert.match(source, /variant: 'no-versions'/);
});
