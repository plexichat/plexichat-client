/**
 * The pre-commit stylelint hook must cover exactly what CI lints, in --fix mode.
 *
 * Pipeline 3129 failed on three themed-ink rules that only needed a blank line
 * before a following comment (`comment-empty-line-before`) in files that landed
 * in commit 8f7f5c5b. `stylelint --fix` rewrites precisely that, and the hook
 * already passes `--fix` -- so a CSS file either bypassed the hook's `files`
 * pattern or bypassed the hook. The pattern read `^src/css/.*\.css$` while the
 * `lint` script lints every stylesheet under `src/`: any stylesheet outside
 * `src/css/` (a module-local `src/js/.../x.css`, say) is CI-linted but never
 * fixed locally, which is exactly how formatting reaches the pipeline.
 *
 * These are scalar assertions over the committed configuration, no YAML parser
 * and no network: the hook block is located by its `id:`, then its `files`,
 * `args` and `types` entries are read out of that block only, so an edit to a
 * neighbouring hook cannot satisfy the check.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = fs.readFileSync(path.join(root, '.pre-commit-config.yaml'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

/** The `- id: <id>` hook block, up to the next hook entry. */
function hookBlock(id) {
    const start = config.indexOf(`- id: ${id}`);
    assert.notEqual(start, -1, `the pre-commit config no longer defines a ${id} hook`);
    const rest = config.slice(start + 1);
    const next = rest.search(/\n\s*- (id|repo):/);
    return next === -1 ? rest : rest.slice(0, next);
}

/** Every CSS file the CI glob reaches, as repo-relative POSIX paths. */
function cssFiles(dir = 'src') {
    const found = [];
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) found.push(...cssFiles(rel));
        else if (entry.name.endsWith('.css')) found.push(rel);
    }
    return found;
}

test('the stylelint hook runs in --fix mode', () => {
    const block = hookBlock('stylelint');
    assert.match(block, /entry: npx stylelint/, 'the hook must invoke stylelint itself');
    assert.match(
        block,
        /args: \[[^\]]*--fix[^\]]*\]/,
        'without --fix the hook can only report formatting, not rewrite it',
    );
    assert.match(block, /types: \[css\]/, 'the hook must be limited to CSS inputs');
});

test('the stylelint hook pattern covers every stylesheet CI lints', () => {
    const block = hookBlock('stylelint');
    const match = block.match(/files: (\S+)/);
    assert.ok(match, 'the stylelint hook must constrain its inputs with files:');

    const lintScript = pkg.scripts?.lint ?? '';
    const lintGlobs = [...lintScript.matchAll(/stylelint\s+"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(
        lintGlobs.includes('src/**/*.css'),
        `the lint script must lint src/**/*.css (found ${JSON.stringify(lintGlobs)})`,
    );

    const files = cssFiles();
    assert.ok(files.length > 0, 'expected tracked CSS under src/');
    for (const file of files) {
        assert.match(
            file,
            new RegExp(match[1]),
            `${file} is linted by CI but the pre-commit hook would skip it`,
        );
    }

    // A stylesheet outside src/css/ is the case the narrower pattern missed.
    assert.match('src/js/modules/widget.css', new RegExp(match[1]));
});
