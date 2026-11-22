import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const init = fs.readFileSync(
    new URL('../../src/js/app/init.js', import.meta.url), 'utf8');
const shell = fs.readFileSync(
    new URL('../../src/js/app/listeners-shell.js', import.meta.url), 'utf8');

test('the stored server URL is read through the bounded storage helper', () => {
    assert.match(
        init,
        /import\s*\{[^}]*\breadStorage\b[^}]*\}\s*from\s*['"]\.\.\/storage\.js['"]/,
    );
    assert.match(init, /readStorage\(\s*['"]plexichat_server_url['"]\s*,\s*['"]['"]\s*\)/);
    assert.doesNotMatch(init, /localStorage\.getItem\(\s*['"]plexichat_server_url['"]\s*\)/);
});

test('popstate history values are type-checked and length-bounded', () => {
    assert.match(shell, /const MAX_HISTORY_STATE_VALUE_LENGTH = 256;/);
    assert.match(
        shell,
        /function boundedHistoryValue\(value\)[\s\S]{0,400}?MAX_HISTORY_STATE_VALUE_LENGTH/,
    );
    assert.match(shell, /popstate[\s\S]{0,600}?boundedHistoryValue\(e\.state\?\.server\)/);
    assert.match(shell, /boundedHistoryValue\(e\.state\?\.channel\)/);
    assert.doesNotMatch(shell, /window\.selectServer\(e\.state\.server\)/);
    assert.doesNotMatch(shell, /window\.selectChannel\(e\.state\.channel\)/);
});
