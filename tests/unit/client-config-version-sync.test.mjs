/**
 * A container must not serve a config.js that names a different release.
 *
 * docker-compose bind-mounts the deployment's docker/runtime/client-config.js
 * over the image's /usr/share/nginx/html/config.js, so the version users see
 * comes from a host file that no image rebuild touches. app.plexichat.com
 * served `version: '1.0.0a136'` from a container running 1.0.0a137 after a
 * manual compose pull, and /version/negotiate then reported a136 as current.
 *
 * deploy.sh corrects the file after its own deploys; the image's entrypoint
 * script now does it on every container start. These tests run that script
 * against a throwaway html directory and pin the wiring that loads it.
 *
 * Run with: node --test tests/unit/client-config-version-sync.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'docker/nginx/30-client-config-version.sh');
const DOCKERFILE = join(ROOT, 'Dockerfile');

const CONFIG = `window.PLEXICHAT_CONFIG = {\n  serverUrl: 'https://api.plexichat.com',\n  hideServerField: true,\n  defaultTheme: 'ocean',\n  version: '1.0.0a136',\n};\n`;

function withHtmlDir(fn) {
    const dir = mkdtempSync(join(tmpdir(), 'client-config-version-'));
    try {
        return fn(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function run(dir, env = {}) {
    return execFileSync('sh', [SCRIPT], {
        env: { ...process.env, PLEXICHAT_HTML_DIR: dir, ...env },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
}

test('a stale version in the mounted config is rewritten to the image version', () => {
    withHtmlDir((dir) => {
        const config = join(dir, 'config.js');
        writeFileSync(config, CONFIG);
        writeFileSync(join(dir, '.client-version'), '1.0.0a137\n');

        const out = run(dir);

        assert.match(out, /version 1\.0\.0a136 -> 1\.0\.0a137/);
        const served = readFileSync(config, 'utf8');
        assert.match(served, /version: '1\.0\.0a137'/);
        // Everything an operator wrote by hand survives.
        assert.match(served, /serverUrl: 'https:\/\/api\.plexichat\.com'/);
        assert.match(served, /defaultTheme: 'ocean'/);
    });
});

test('the file is rewritten in place, so a bind mount keeps serving it', () => {
    withHtmlDir((dir) => {
        const config = join(dir, 'config.js');
        writeFileSync(config, CONFIG);
        writeFileSync(join(dir, '.client-version'), '1.0.0a137\n');
        const before = statSync(config).ino;

        run(dir);

        assert.equal(
            statSync(config).ino,
            before,
            'replacing the file (sed -i) leaves the container on the old inode',
        );
    });
});

test('a config that already names the image version is left untouched', () => {
    withHtmlDir((dir) => {
        const config = join(dir, 'config.js');
        writeFileSync(config, CONFIG.replace('1.0.0a136', '1.0.0a137'));
        writeFileSync(join(dir, '.client-version'), '1.0.0a137');
        const before = readFileSync(config, 'utf8');
        const mtime = statSync(config).mtimeMs;

        const out = run(dir);

        assert.equal(out.trim(), '', 'a no-op must not announce a correction');
        assert.equal(readFileSync(config, 'utf8'), before);
        assert.equal(statSync(config).mtimeMs, mtime);
    });
});

test('a config without a version line is not given one', () => {
    withHtmlDir((dir) => {
        const config = join(dir, 'config.js');
        const content = "window.PLEXICHAT_CONFIG = { serverUrl: '' };\n";
        writeFileSync(config, content);
        writeFileSync(join(dir, '.client-version'), '1.0.0a137');

        run(dir);

        assert.equal(readFileSync(config, 'utf8'), content);
    });
});

test('a missing runtime config or baked version is not an error', () => {
    withHtmlDir((dir) => {
        assert.equal(run(dir).trim(), '', 'no config.js: nothing to correct');
        writeFileSync(join(dir, 'config.js'), CONFIG);
        assert.equal(run(dir).trim(), '', 'no .client-version: nothing to correct');
    });
});

test('the image bakes its version and installs the script as an entrypoint hook', () => {
    const dockerfile = readFileSync(DOCKERFILE, 'utf8');
    assert.match(
        dockerfile,
        /RUN node -p "require\('\.\/package\.json'\)\.version" > \/app\/VERSION/,
        'the image must bake the version it serves',
    );
    assert.match(
        dockerfile,
        /COPY --from=builder \/app\/VERSION \/usr\/share\/nginx\/html\/\.client-version/,
        'the baked version must land next to the served bundle',
    );
    assert.match(
        dockerfile,
        /COPY docker\/nginx\/30-client-config-version\.sh \/docker-entrypoint\.d\//,
        'the script must be loaded by the base image entrypoint',
    );
    assert.match(
        dockerfile,
        /RUN chmod \+x \/docker-entrypoint\.d\/30-client-config-version\.sh/,
        'the entrypoint hook must be executable',
    );
});
