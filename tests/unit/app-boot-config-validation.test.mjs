// The boot path must validate every candidate server URL before it becomes the
// API base. init.js used to prefer raw PLEXICHAT_CONFIG.serverUrl, defeating
// the checks config-bootstrap.js applies to the same value.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isValidBootServerUrl,
  resolveBootServerUrl,
} from '../../src/js/app/boot-config.js';

const BASE = 'https://chat.example.com/app';

test('web server URLs are accepted', () => {
  assert.equal(isValidBootServerUrl('https://api.example.com', BASE), true);
  assert.equal(isValidBootServerUrl('http://localhost:8080', BASE), true);
});

test('non-web schemes, credentials, control chars and protocol-relative values are rejected', () => {
  for (const value of [
    '',
    null,
    42,
    '   ',
    'javascript:alert(1)',
    'data:text/html,<script>',
    '//evil.example.com',
    '\\\\evil.example.com',
    'https://user:pass@api.example.com',
    'https://api.example.com\nX-Injected: 1',
    'https://api.example.com\u0000',
    'x'.repeat(2049),
  ]) {
    assert.equal(isValidBootServerUrl(value, BASE), false, String(value));
  }
});

test('a valid relative value resolves against the page origin', () => {
  assert.equal(
    isValidBootServerUrl('/api', BASE),
    true,
  );
});

test('resolveBootServerUrl skips a tampered config and never lets it outrank the validated default', () => {
  const chosen = resolveBootServerUrl({
    configServerUrl: 'https://user:secret@attacker.example',
    storedServerUrl: 'javascript:alert(1)',
    defaultServerUrl: 'https://api.example.com',
    fallbackOrigin: 'https://chat.example.com',
  }, BASE);
  assert.equal(chosen, 'https://api.example.com');
});

test('resolveBootServerUrl keeps the historical priority when all candidates are valid', () => {
  assert.equal(resolveBootServerUrl({
    configServerUrl: 'https://config.example.com',
    storedServerUrl: 'https://stored.example.com',
    defaultServerUrl: 'https://default.example.com',
    fallbackOrigin: 'https://chat.example.com',
  }, BASE), 'https://config.example.com');

  assert.equal(resolveBootServerUrl({
    configServerUrl: '',
    storedServerUrl: 'https://stored.example.com',
    defaultServerUrl: 'https://default.example.com',
    fallbackOrigin: 'https://chat.example.com',
  }, BASE), 'https://stored.example.com');
});

test('resolveBootServerUrl falls back to same-origin when nothing is valid', () => {
  assert.equal(resolveBootServerUrl({
    configServerUrl: 'javascript:alert(1)',
    storedServerUrl: null,
    defaultServerUrl: '//attacker.example',
    fallbackOrigin: 'https://chat.example.com',
  }, BASE), 'https://chat.example.com');
});

test('init.js resolves the boot URL through the validator instead of raw config', () => {
  const init = fs.readFileSync(
    new URL('../../src/js/app/init.js', import.meta.url), 'utf8');
  assert.match(init, /import\s*\{[^}]*resolveBootServerUrl[^}]*\}\s*from\s*['"]\.\/boot-config\.js['"]/);
  assert.match(init, /const savedApiUrl\s*=\s*resolveBootServerUrl\(\{/);
  assert.match(init, /configServerUrl:\s*cfg\.serverUrl/);
  assert.match(init, /defaultServerUrl:\s*window\.PLEXICHAT_DEFAULT_SERVER/);
  assert.doesNotMatch(init, /const configUrl\s*=\s*\(cfg\.serverUrl\s*\|\|\s*""\)\.trim\(\)/);
  assert.doesNotMatch(init, /savedApiUrl\s*=\s*configUrl\s*\|\|/);
});
