/**
 * The client's release version must be published consistently, everywhere.
 *
 * `package.json`'s `version` is what the release tag, the published bundle and
 * the CI build marker are built from. Everything else that *states* the current
 * build has to agree with it, or the client reports a version it is not:
 *
 *   - `public/config.js` carries it into the browser (`window.PLEXICHAT_CONFIG`
 *     feeds version negotiation and the update banner),
 *   - `src/js/api/core.js` falls back to it when no config has been injected,
 *   - the READMEs and deployment docs tell an operator which build to run.
 *
 * The entry pages' `/config.js?v=` value is deliberately NOT checked here: it is
 * a placeholder. The `fullCacheBust` plugin rewrites it to a content hash of the
 * built `config.js` (`?v=92fffbae0ecd`), so the literal in `src/` never ships and
 * pinning it to the release version would only force eight pointless edits per
 * bump. What is checked is that every page still asks for `/config.js` at all.
 *
 * This drift is not hypothetical. The version bump to a.1.0-131 updated
 * `package.json`, `src/js/api/core.js` and the lockfile, and missed the rest:
 * a.1.0-131 shipped pages loading `/config.js?v=a.1.0-124-cfg1`, a build
 * template whose `version` field still said a.1.0-124, and docs quoting 124 —
 * which the public deployment then served, because nginx preferred the
 * build-time `config.js.gz` twin over the overlaid file. A reviewer cannot spot
 * that across ten files; this test can.
 *
 * When a pattern stops matching, the file moved — update the pattern. When it
 * matches a different version, the bump missed that file.
 *
 * Run with: node --test tests/unit/version-strings.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const VERSION_TAG = /^(\d+)\.(\d+)\.(\d+)(?:(a|b|rc)(\d+))?(?:\.post(\d+))?(?:\.dev(\d+))?(?:\+(.+))?$/;

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/**
 * (path, pattern, note) for every hand-maintained claim about the current
 * build. The pattern's first group is the version it states; historical or
 * illustrative versions are deliberately not matched, so each one is narrow.
 */
const PUBLISHED_CLAIMS = [
    ['public/config.js', /^\s*version: "([^"]+)"/m, 'dev-server runtime config'],
    ['src/js/api/core.js', /window\.PLEXICHAT_CONFIG\?\.version \|\| "([^"]+)"/m, 'client version fallback'],
    ['README.md', /The app version is `([^`]+)`/, "README 'app version' line"],
    ['README.md', /^git push origin (\d+\.\d+\.\d+(?:(a|b|rc)\d+)?)?$/m, 'README release-tag example'],
    ['src/README.md', /`version` to `([^`]+)`/, 'src README package.json description'],
    ['docs/README.md', /package\.json:3\s+# Version (\d+\.\d+\.\d+(?:(a|b|rc)\d+)?)/, 'docs tree version comment'],
    ['docs/deployment.md', /The current version is `([^`]+)`/, 'deployment doc version claim'],
    ['docs/deployment.md', /— version `([^`]+)`/, 'deployment doc build line'],
];

test('package.json publishes a well-formed release version', () => {
    assert.match(VERSION, VERSION_TAG, `package.json version ${JSON.stringify(VERSION)} is not PEP 440`);
});

for (const [path, pattern, note] of PUBLISHED_CLAIMS) {
    test(`${path} states the current version (${note})`, () => {
        const found = [...read(path).matchAll(new RegExp(pattern, `${pattern.flags}g`))]
            .map((match) => match[1]);
        assert.ok(found.length > 0, `${note}: the pattern no longer matches anything in ${path}; the text moved`);
        const stale = [...new Set(found.filter((value) => value !== VERSION))];
        assert.deepEqual(stale, [], `${note}: ${path} states ${stale} but package.json says ${VERSION}`);
    });
}

test('every entry page loads its config.js', () => {
    const pages = readdirSync(join(ROOT, 'src')).filter((name) => name.endsWith('.html'));
    const missing = [];
    for (const page of pages) {
        const source = read(join('src', page));
        const match = /\/config\.js\?v=([^"']+)/.exec(source);
        // The value is a placeholder the build replaces with a content hash.
        if (!match || match[1].trim() === '') missing.push(page);
    }
    assert.deepEqual(missing, [], 'these entry pages no longer load /config.js with a cache-busting query');
    assert.ok(
        pages.filter((name) => /\/config\.js\?v=/.test(read(join('src', name)))).length >= 8,
        `expected the entry pages to load /config.js, found ${pages.length} page(s)`,
    );
});
