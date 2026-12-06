// Plain-stub, scalar/attribute regression for the skip-to-main affordance.
// Reads raw HTML/CSS text only: no DOM construction, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

const PAGES = {
    'app.html': 'main-content',
    'suite.html': 'suite-main',
    'settings.html': 'settings-main',
    'error.html': 'main',
    'forgot-password.html': 'main',
    'index.html': 'main',
    'oauth-callback.html': 'main',
    'register.html': 'main',
    'reset-password.html': 'main',
};

const FOCUS = /<(a|button|input|select|textarea)\b[^>]*>/gi;

function attr(tag, name) {
    const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
    return m ? m[1] : null;
}

for (const [file, id] of Object.entries(PAGES)) {
    test(`${file}: skip link resolves to one focusable main target`, () => {
        const html = read(`src/${file}`);
        const links = [...html.matchAll(FOCUS)]
            .map((m) => m[0])
            .filter((t) => /^<a\b/i.test(t) && /\bskip-link\b/.test(attr(t, 'class') || ''));
        assert.equal(links.length, 1, `${file} must expose exactly one .skip-link`);
        assert.equal(attr(links[0], 'href'), `#${id}`,
            `${file} skip link must target #${id}`);

        const tags = [...html.matchAll(/<[^>]*\bid="[^"]*"[^>]*>/gi)].map((m) => m[0]);
        const targets = tags.filter((t) => attr(t, 'id') === id);
        assert.equal(targets.length, 1, `${file} must have exactly one #${id}`);
        assert.equal(attr(targets[0], 'tabindex'), '-1',
            `${file} #${id} must be programmatically focusable`);
    });
}

test('skip link is revealed on :focus, layout-neutral and token-backed', () => {
    const css = read('src/css/base/reset.css');
    const base = css.match(/\.skip-link\s*\{([^}]*)\}/i);
    assert.ok(base, 'reset.css must define .skip-link');
    assert.doesNotMatch(base[1], /display\s*:\s*none|visibility\s*:\s*hidden/i);
    assert.match(base[1], /transform\s*:\s*translateY\(-\d/i);

    const reveal = css.match(/\.skip-link:focus\s*(?:,\s*\.skip-link:focus-visible)?\s*\{([^}]*)\}/i);
    assert.ok(reveal, '.skip-link must reveal on plain :focus');
    assert.match(reveal[1], /transform\s*:\s*translateY\(0/i,
        'reveal must be a transform so it stays layout-neutral');
    assert.match(reveal[1], /outline\s*:\s*2px\s+solid\s+var\(--ring\)/i,
        'focus cue must use the shared focus token');
});
