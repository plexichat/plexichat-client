/**
 * The client's release version must be published consistently, everywhere.
 *
 * `package.json`'s `version` is what the release tag, the published bundle and
 * the CI build marker are built from. Everything else that *states* the current
 * build has to agree with it, or the client reports a version it is not:
 *
 *   - `public/config.js` carries it into the browser (`window.PLEXICHAT_CONFIG`
 *     feeds version negotiation and the update banner),
 *   - every entry page appends it to `/config.js?v=<version>` so a release
 *     busts the edge cache of the runtime config,
 *   - `src/js/api/core.js` falls back to it when no config has been injected,
 *   - the READMEs and deployment docs tell an operator which build to run.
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
const VERSION_TAG = /^[abcr]\.\d+\.\d+-\d+$/;

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/**
 * (path, pattern, note) for every hand-maintained claim about the current
 * build. The pattern's first group is the version it states; historical or
 * illustrative versions are deliberately not matched, so each one is narrow.
 */
const PUBLISHED_CLAIMS = [
    ['public/config.js', /^\s*version: "([^"]+)"/m, 'build-time runtime config'],
    ['src/js/api/core.js', /window\.PLEXICHAT_CONFIG\?\.version \|\| "([^"]+)"/m, 'client version fallback'],
    ['README.md', /The app version is `([^`]+)`/, "README 'app version' line"],
    ['README.md', /^git push origin ([abcr]\.\d+\.\d+-\d+)$/m, 'README release-tag example'],
    ['src/README.md', /`version` to `([^`]+)`/, 'src README package.json description'],
    ['docs/README.md', /package\.json:3\s+# Version ([abcr]\.\d+\.\d+-\d+)/, 'docs tree version comment'],
    ['docs/deployment.md', /The current version is `([^`]+)`/, 'deployment doc version claim'],
    ['docs/deployment.md', /— version `([^`]+)`/, 'deployment doc build line'],
];

test('package.json publishes a well-formed release version', () => {
    assert.match(VERSION, VERSION_TAG, `package.json version ${JSON.stringify(VERSION)} is not a.X.Y-N`);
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

test('every entry page asks for its config.js at the current version', () => {
    const pages = readdirSync(join(ROOT, 'src')).filter((name) => name.endsWith('.html'));
    const references = [];
    for (const page of pages) {
        for (const match of read(join('src', page)).matchAll(/\/config\.js\?v=([^"']+)/g)) {
            references.push([page, match[1]]);
        }
    }
    assert.ok(
        references.length >= 8,
        `expected every entry page to load /config.js, found ${references.length} reference(s) in ${pages.length} page(s)`,
    );
    const stale = [...new Set(references.filter(([, v]) => v !== VERSION).map(([page, v]) => `${page}: ${v}`))];
    assert.deepEqual(
        stale,
        [],
        `these pages cache-bust /config.js at a version package.json does not publish: ${stale.join(', ')}`,
    );
});
