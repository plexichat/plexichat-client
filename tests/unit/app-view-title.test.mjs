/**
 * SPA view titles (WCAG 2.4.2 Page Titled).
 *
 * The chat shell is a single document: switching servers/channels pushes a
 * history entry and repaints the #content-title h1, but document.title stayed
 * the generic "Plexichat" (or the unread counter's "(n) Plexichat") for every
 * view. A tab, bookmark, history entry or screen-reader window list could not
 * tell two conversations apart, and the unread counter and the routing code
 * each overwrote the other's half.
 *
 * Scalar assertions on the composer + a fake document. Wiring assertions read
 * the shipped sources so a later refactor cannot silently drop the calls.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const {
    APP_TITLE,
    VIEW_TITLE_LABEL_LIMIT,
    composeViewTitle,
    syncViewTitle,
} = await import('../../src/js/app/view-title.js');

function fakeDocument(headingText, initialTitle = 'Plexichat Alpha') {
    let title = initialTitle;
    let writes = 0;
    const doc = {
        getElementById(id) {
            return id === 'content-title' ? { textContent: headingText } : null;
        },
    };
    Object.defineProperty(doc, 'title', {
        get: () => title,
        set: (value) => {
            title = String(value);
            writes += 1;
        },
    });
    return { doc, writes: () => writes, title: () => title };
}

test('the composed title names the active view and keeps the app suffix', () => {
    assert.equal(APP_TITLE, 'Plexichat');
    assert.equal(composeViewTitle({ label: '#general' }), '#general - Plexichat');
    assert.equal(composeViewTitle({ label: '@alice' }), '@alice - Plexichat');
    assert.equal(
        composeViewTitle({ label: '#general', unread: 3 }),
        '(3) #general - Plexichat',
    );
    assert.equal(composeViewTitle({ label: '', unread: 3 }), '(3) Plexichat');
    assert.equal(composeViewTitle({}), 'Plexichat');
    assert.equal(composeViewTitle(), 'Plexichat');
});

test('hostile unread values are normalized to a non-negative integer', () => {
    assert.equal(composeViewTitle({ label: 'x', unread: '4' }), '(4) x - Plexichat');
    assert.equal(composeViewTitle({ label: 'x', unread: 2.9 }), '(2) x - Plexichat');
    assert.equal(composeViewTitle({ label: 'x', unread: -1 }), 'x - Plexichat');
    assert.equal(composeViewTitle({ label: 'x', unread: Number.NaN }), 'x - Plexichat');
    assert.equal(composeViewTitle({ label: 'x', unread: Number.POSITIVE_INFINITY }), 'x - Plexichat');
    assert.equal(composeViewTitle({ label: 'x', unread: null }), 'x - Plexichat');
});

test('labels collapse whitespace and cap at the shared limit', () => {
    assert.equal(composeViewTitle({ label: '  #general \n  chat  ' }), '#general chat - Plexichat');
    const long = 'x'.repeat(VIEW_TITLE_LABEL_LIMIT + 40);
    const composed = composeViewTitle({ label: long });
    assert.equal(composed.endsWith(' - Plexichat'), true);
    const label = composed.slice(0, -' - Plexichat'.length);
    assert.equal(label.length, VIEW_TITLE_LABEL_LIMIT);
    assert.equal(label.endsWith('…'), true);
});

test('syncing reads the visible h1 and writes the title once per change', () => {
    const { doc, writes, title } = fakeDocument('#general');

    assert.equal(syncViewTitle(doc), '#general - Plexichat');
    assert.equal(title(), '#general - Plexichat');
    assert.equal(writes(), 1);

    // A re-render of the same view must not rewrite the document title.
    assert.equal(syncViewTitle(doc), '#general - Plexichat');
    assert.equal(writes(), 1);

    // The unread half changes without dropping the view name.
    assert.equal(syncViewTitle(doc, { unread: 5 }), '(5) #general - Plexichat');
    assert.equal(writes(), 2);

    // A new view keeps the last unread total.
    doc.getElementById = (id) => (id === 'content-title' ? { textContent: 'Welcome' } : null);
    assert.equal(syncViewTitle(doc), '(5) Welcome - Plexichat');
    assert.equal(writes(), 3);
});

test('a missing heading or document degrades to the plain app title', () => {
    const missing = fakeDocument(null);
    assert.equal(syncViewTitle(missing.doc, { unread: 0 }), 'Plexichat');
    assert.equal(missing.title(), 'Plexichat');

    assert.equal(syncViewTitle(null, { unread: 0 }), 'Plexichat');
    assert.equal(syncViewTitle({ getElementById: () => null }, { unread: 0 }), 'Plexichat');

    // A document without a heading lookup must not throw.
    assert.equal(syncViewTitle({}, { unread: 0 }), 'Plexichat');
});

// Wiring assertions read the shipped sources: the routing code owns the view
// half, the unread badge code owns the counter half, and both go through the
// one composer.
const menus = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url),
    'utf8',
);
const unread = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-unread-create.js', import.meta.url),
    'utf8',
);
const serverList = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url),
    'utf8',
);

test('channel routing publishes the h1 view name', () => {
    assert.match(
        menus,
        /import\s*\{\s*syncViewTitle\s*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/app\/view-title\.js['"]/,
    );
    assert.equal((menus.match(/syncViewTitle\(document\);/g) || []).length, 1);
});

test('the unread badge owns only the counter half of the title', () => {
    assert.match(
        unread,
        /import\s*\{\s*syncViewTitle\s*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/app\/view-title\.js['"]/,
    );
    assert.match(unread, /syncViewTitle\(document,\s*\{\s*unread:\s*total\s*\}\);/);
    assert.doesNotMatch(unread, /document\.title\s*=/);
});

test('returning to the welcome view republishes its title', () => {
    assert.match(serverList, /syncViewTitle\(document\);/);
    assert.ok(
        (serverList.match(/content-title'\)\.textContent = 'Welcome';/g) || []).length
            <= (serverList.match(/syncViewTitle\(document\);/g) || []).length,
        'every Welcome repaint is followed by a title sync',
    );
});
