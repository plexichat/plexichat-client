import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import { SERVER } from './formula_server.mjs';

// The API reference pages are rendered by the BACKEND docs renderer
// (src/api/routes/docs/renderer.py), not by client code. This test renders a
// representative request/response snippet with that renderer and checks a few
// scalar facts about the result: fenced samples carry a copy-to-clipboard
// affordance, keep their language class and auth placeholder, and are
// HTML-escaped. It deliberately avoids DOM deep-diffing.
const skip = SERVER.probeSkip || SERVER.checkoutSkip;

function renderDocsSample() {
    const root = SERVER.requireRoot();
    const python = SERVER.requirePython();
    const sourcePath = JSON.stringify(`${root}/src`);
    const configPath = JSON.stringify('/tmp/opencode/plexichat-docs-copy-btn-config.json');
    const snippet = [
        'import sys',
        `sys.path.insert(0, ${sourcePath})`,
        'import utils.config as config',
        `config.setup(config_path=${configPath}, default_config={})`,
        'from src.api.routes.docs.renderer import markdown_to_html, MISTUNE_AVAILABLE',
        'from src.api.routes.docs.config import DocsConfig',
        'src = "```bash\\ncurl -H \'Authorization: Bearer YOUR_SESSION_TOKEN\' https://localhost/api/v1\\n```\\n\\n```python\\nprint(\'<script>alert(1)</script>\')\\n```\\n"',
        'print("RENDER_START")',
        'print("MISTUNE=" + str(MISTUNE_AVAILABLE))',
        'print(markdown_to_html(src, "Page", DocsConfig(), "/"))',
        'print("RENDER_END")',
    ].join('\n');

    const result = spawnSync(python, ['-c', snippet], {
        cwd: root,
        encoding: 'utf8',
        timeout: 120000,
    });
    assert.equal(result.status, 0, `backend renderer probe failed: ${result.stderr}`);
    const stdout = result.stdout;
    const start = stdout.indexOf('RENDER_START');
    const end = stdout.indexOf('RENDER_END');
    assert.ok(start !== -1 && end !== -1, 'renderer probe did not emit its markers');
    return stdout.slice(start, end);
}

test('backend docs code samples expose a copy button and stay escaped', { skip }, () => {
    const output = renderDocsSample();

    // The production path must be mistune (the fallback is not what ships).
    assert.equal(output.includes('MISTUNE=True'), true);
    // Each fenced sample gets the existing copy affordance: a .copy-btn whose
    // data-target names the <code> element it copies.
    assert.equal(output.includes('class="copy-btn"'), true);
    const target = output.match(/data-target="([^"]+)"/);
    assert.ok(target, 'copy button carries a data-target');
    assert.equal(output.includes(`id="${target[1]}"`), true);
    // Language highlighting and the auth placeholder survive the change.
    assert.equal(output.includes('language-bash'), true);
    assert.equal(output.includes('language-python'), true);
    assert.equal(output.includes('Bearer YOUR_SESSION_TOKEN'), true);
    // A fence cannot inject markup: <script> is escaped, never live.
    assert.equal(output.includes('&lt;script&gt;'), true);
    assert.equal(output.includes('<script>'), false);
});
