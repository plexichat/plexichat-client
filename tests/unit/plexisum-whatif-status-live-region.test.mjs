/**
 * UX-ZA132 regression: PlexiSum's "Goal Seek", "Solver" and "Data table"
 * panels rewrote their outcome (failure reason or computed result summary)
 * with textContent/innerHTML into a plain stage <div> that had no role, no
 * aria-live and no change guard, so screen-reader users were never told what
 * a run produced. Each stage now mounts one polite status node up front and
 * every outcome write goes through it behind an identical-text guard.
 * Scalar / attribute-only assertions on raw source bytes; no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);
const source = () => readFileSync(SRC, 'utf8');

function stageSetups() {
  const code = source();
  const markers = [...code.matchAll(/stage\.className = '(plexisum-solver-stage|plexisum-data-table-stage)';/g)];
  assert.equal(markers.length, 3, 'two solver stages + one data-table stage');
  return markers.map((m) => {
    const end = code.indexOf('body.append(', m.index);
    assert.ok(end > m.index, 'stage must be mounted into the panel body');
    return code.slice(m.index, end);
  });
}

test('all what-if stages mount a persistent polite status outcome node', () => {
  for (const setup of stageSetups()) {
    assert.match(setup, /const outcome = document\.createElement\('p'\)/);
    assert.match(setup, /outcome\.setAttribute\('role', 'status'\)/);
    assert.match(setup, /outcome\.setAttribute\('aria-live', 'polite'\)/);
    assert.match(setup, /outcome\.setAttribute\('aria-atomic', 'true'\)/);
    assert.equal((setup.match(/outcome\.setAttribute\('role', 'status'\)/g) || []).length, 1);
    assert.equal((setup.match(/outcome\.setAttribute\('aria-live', 'polite'\)/g) || []).length, 1);
    assert.doesNotMatch(setup, /aria-live['"],\s*['"]off/);
  }
});

test('no unguarded stage.textContent/innerHTML outcome write remains', () => {
  const code = source();
  assert.doesNotMatch(code, /stage\.textContent\s*=\s*result\.error/);
  assert.doesNotMatch(code, /stage\.innerHTML\s*=\s*''/);
  assert.equal((code.match(/stage\.replaceChildren\(outcome/g) || []).length, 6);
});

test('result summaries and errors use guarded writes into the announced node', () => {
  const code = source();
  assert.ok(code.includes('const summaryText = `${byCell.value} →'), 'goal-seek copy prepared before write');
  assert.ok(code.includes('const summaryText = `${maximize ?'), 'solver copy prepared before write');
  const guardedSummary = "if (outcome.textContent !== summaryText) outcome.textContent = summaryText;";
  const guardedError = "if (outcome.textContent !== result.error) outcome.textContent = result.error;";
  assert.equal(code.split(guardedSummary).length - 1, 2);
  assert.equal(code.split(guardedError).length - 1, 3);
});
