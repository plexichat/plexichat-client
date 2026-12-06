// Accessibility regression (WCAG 1.3.1 / 2.4.6): the User Profile dialog in
// app.html titled itself with an <h3> username while every sibling modal on
// the page uses an <h2>. With no h2 in the dialog, the username skipped a
// level in the screen-reader heading outline. Scalar/source assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/app.html', import.meta.url);
function html() { return readFileSync(HTML_URL, 'utf8'); }

function profileDialogMarkup() {
    const src = html();
    const start = src.indexOf('<div id="user-profile-modal"');
    assert.ok(start >= 0, 'app.html must define the User Profile dialog');
    const end = src.indexOf('<!-- Add/Join Server Modal -->', start);
    assert.ok(end > start, 'User Profile dialog markup must be bounded');
    return src.slice(start, end);
}

test('User Profile dialog title is an h2 like its sibling modal titles', () => {
    const markup = profileDialogMarkup();
    assert.match(markup, /<h2 id="profile-username" class="profile-username">/,
        'visible username title must be an h2, the modal-title level');
    assert.doesNotMatch(markup, /<h3\b/,
        'no level-skipping h3 heading may remain in the profile dialog');
    assert.doesNotMatch(html(), /<h3 id="profile-username">/,
        'h3 username title must not remain anywhere in app.html');
    const src = html();
    assert.match(src, /<h2>Add a Server<\/h2>/, 'sibling modal title stays h2');
    assert.match(src, /<h2 id="channel-modal-title">Create Channel<\/h2>/,
        'sibling modal with an id stays h2');
});
