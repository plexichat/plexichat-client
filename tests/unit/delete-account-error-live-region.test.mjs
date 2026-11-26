/**
 * A11y regression (WCAG 4.1.3 Status Messages): the delete-account modal's
 * inline #delete-account-error div is the only feedback for a failed async
 * PlexiAPI.deleteAccount() round-trip (server result.error copy or a thrown
 * network error). It used to be a plain <div class="error-message"> in
 * settings.html with no live-region semantics and no toast in either branch,
 * so screen readers were never told the deletion failed. It now carries an
 * assertive announcement mechanism. Scalar / attribute assertions only;
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = new URL('../../src/settings.html', import.meta.url);
const SRC = new URL('../../src/js/settings/account/delete.js', import.meta.url);

function errorTag() {
    const html = readFileSync(HTML, 'utf8');
    const match = html.match(/<div\b[^>]*\bid="delete-account-error"[^>]*>/i);
    assert.ok(match, 'settings.html must render #delete-account-error');
    return match[0];
}

function attrs(tag) {
    return {
        role: (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '',
        live: (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '',
    };
}

test('delete-account-error announces the async deletion failure', () => {
    const a = attrs(errorTag());
    assert.equal(a.role, 'alert', 'the inline error is an assertive alert');
    assert.equal(a.live, 'assertive', 'the inline error is a polite/assertive live region');
});

test('delete-account-error is one live region with no duplicate announcer', () => {
    const tag = errorTag();
    assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
    assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('both async failure paths write inline into the announced element', () => {
    const src = readFileSync(SRC, 'utf8');
    assert.match(
        src,
        /error\.textContent\s*=\s*errorMsg/,
        'the async result.error branch populates the announced inline node',
    );
    assert.match(
        src,
        /error\.textContent\s*=\s*['"]Failed to schedule deletion\. Please try again\.['"]/,
        'the caught async failure populates the same announced inline node',
    );
});
