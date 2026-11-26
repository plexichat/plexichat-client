/**
 * Critical-path guard for the Report / Audit-Log modal view.
 *
 * entry-main.js imports ./features, whose barrel used to import ./reports.js
 * statically. That put the report dialog and the audit-log renderer on every
 * chat load although both are opened only by a message context-menu item or
 * the rarely-used "My Audit Logs" settings button. The adapters keep the
 * PlexiFeatures methods synchronous; the chunk is fetched on first open
 * behind one cached dynamic import. Scalar/source assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entry = read('src/js/entry-main.js');
const features = read('src/js/features/index.js');
const adapter = read('src/js/features/lazy-reports.js');

test('the report/audit view is not on the chat initial import graph', () => {
  assert.match(entry, /import\s+['"]\.\/features['"]/);
  assert.doesNotMatch(features, /from\s+['"]\.\/reports\.js['"]/);
  assert.match(features, /from\s+['"]\.\/lazy-reports\.js['"]/);
});

test('the view chunk uses one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/reports\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('the synchronous PlexiFeatures surface is preserved', () => {
  assert.match(features, /showEnhancedReportModal:\s*reports\.showEnhancedReportModal/);
  assert.match(features, /showUserAuditLogsModal:\s*reports\.showUserAuditLogsModal/);
  assert.match(features, /_renderAuditLogEntries:\s*reports\._renderAuditLogEntries/);
  for (const name of ['showEnhancedReportModal', 'showUserAuditLogsModal', '_renderAuditLogEntries']) {
    assert.match(adapter, new RegExp(`${name}:\\s*onDemand\\('${name}'\\)`));
  }
});

test('earlier lazy-loading guards stay untouched', () => {
  assert.match(entry, /import\s+['"]\.\/lazy-suite['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-editors['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-artifact-panel['"]/);
  assert.match(entry, /import\s+['"]\.\/servers['"]/);
  for (const mod of ['suite/launcher', 'artifact-editor', 'plexiscribe', 'plexiscript',
                     'whiteboard', 'artifact-panel', 'qr', 'pickers', 'reports']) {
    assert.doesNotMatch(entry, new RegExp(`import\\s+['"]\\./${mod}['"]`));
  }
});
