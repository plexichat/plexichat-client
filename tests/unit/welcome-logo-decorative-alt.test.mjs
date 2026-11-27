/**
 * Accessibility regression (WCAG 1.1.1): the welcome screen's favicon logo is
 * decorative -- the adjacent <h2>Welcome to Plexichat</h2> already exposes the
 * brand name as text. A non-empty alt made screen readers announce the brand
 * twice ("Plexichat, graphic" followed by the heading). Decorative images must
 * carry alt="" so assistive tech skips them. Scalar/attribute source assertions
 * only -- no happy-dom DOM construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = readFileSync(path.join(ROOT, 'src/app.html'), 'utf8');

function welcomeWindow() {
    const start = html.indexOf('<section class="welcome-screen"');
    assert.notEqual(start, -1, 'welcome screen section is present');
    return html.slice(start, start + 600);
}

test('welcome-screen logo image is decorative (empty alt)', () => {
    const block = welcomeWindow();
    const img = block.match(/<div class="welcome-logo">\s*<img\b[^>]*>/i);
    assert.ok(img, 'welcome-logo contains an img element');
    const alt = img[0].match(/\balt=["']([^"']*)["']/i);
    assert.ok(alt, 'welcome logo img has an alt attribute');
    assert.equal(alt[1], '', 'decorative welcome logo alt is empty');
});

test('adjacent welcome heading still conveys the brand name', () => {
    assert.match(welcomeWindow(), /<h2>Welcome to Plexichat<\/h2>/,
        'heading provides the brand name, so the logo image is redundant');
});
