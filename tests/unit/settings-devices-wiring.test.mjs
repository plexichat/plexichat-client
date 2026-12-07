/**
 * Regression: the Known Devices settings section was dead on the settings
 * page. devices.js exports loadDevices(), but the live bootstrap
 * (settings/bootstrap.js) never imported or called it -- only the legacy
 * settings/index.js init did, and that init is not the one registered on
 * DOMContentLoaded. #devices-list kept its "Loading devices..." placeholder
 * forever, so the rename / forget device controls never became reachable.
 *
 * Source-text assertion only (same pattern as the revoke-all wiring
 * regression): this is a wiring bug, and importing the whole bootstrap in a
 * unit test would pull in every settings section.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bootstrap = readFileSync(
  new URL('../../src/js/settings/bootstrap.js', import.meta.url),
  'utf8'
);

test('the settings bootstrap loads the known-devices list', () => {
  assert.match(
    bootstrap,
    /import \{[^}]*\bloadDevices\b[^}]*\} from '\.\/sessions\/devices\.js'/,
    'bootstrap imports loadDevices'
  );
  assert.match(
    bootstrap,
    /\bawait loadDevices\(\);/,
    'bootstrap awaits loadDevices so #devices-list is populated'
  );
});
